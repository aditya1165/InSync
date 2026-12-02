// Secret redaction before any model call (NFR-PR-02, PC §4.12, E-7). The gateway applies it to every
// string of the data block before keying and sending, so no input path can skip it.
//
// Masked: key and token shapes (shared/config.ts SECRET_PATTERNS: sk-, ghp_ and the other GitHub
// tokens, xox*-, xapp-, AKIA, JWT), whole PEM private-key blocks, bearer tokens, passwords in URLs,
// values assigned to password/secret/token/API-key names, env-file values, and Luhn-valid card
// numbers. Kept: field and identifier names (`api_key`, `password: string`, `useAuthToken()`), so the
// analysis still sees what changed. Also masks Slack user mentions (<@U…>), so no real user ID reaches
// a model even outside a pseudonymized thread.
import { SECRET_PATTERNS } from '#shared/config.ts';

export const REDACTED = '[REDACTED]';

const withGlobalFlag = (re: RegExp) => new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);

const PEM_BLOCK = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;
const TOKEN_SHAPES = SECRET_PATTERNS.map(withGlobalFlag);
const BEARER = /\b(Bearer[ \t]+)[A-Za-z0-9._~+/-]{8,}=*/g;
const URL_PASSWORD = /\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]+@/gi;

/** A name that ends in a secret word (db_password, OPENAI_API_KEY, x-api-key, client_secret, auth_token). */
const SECRET_NAME = String.raw`[A-Za-z0-9_-]*?(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|credentials?)`;
const ASSIGNED_SECRET = new RegExp(
  String.raw`(?<![A-Za-z0-9_-])(${SECRET_NAME}["']?[ \t]*[:=][ \t]*)("[^"\n]*"|'[^'\n]*'|\x60[^\x60\n]*\x60|[^\s"'\x60,;(){}\[\]<>]+)(\()?`,
  'gi',
);
/** Unquoted values that are code or a type, not a secret: `password: string`, `token = cfg.token`. */
const CODE_VALUE = /^(?:string|number|boolean|null|undefined|true|false|object|any|unknown|never)$|^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/i;

/** An env-file line, also inside a numbered excerpt ("12| ") or a diff hunk ('+', '-', ' '). */
const ENV_LINE = /^((?:\d+\|[ \t]?)?[+\- ]?[ \t]*(?:export[ \t]+)?[A-Z][A-Z0-9_]*=)(\S.*)$/gm;
const CARD_CANDIDATE = /(?<![\d.])\d(?:[ -]?\d){12,18}(?![\d.])/g;
const USER_MENTION = /<@[UW][A-Z0-9]{2,}(?:\|[^>]*)?>/g;

function luhnValid(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

function maskAssigned(_match: string, name: string, value: string, call: string | undefined): string {
  if (call) return `${name}${value}(`; // a function call: code, not a secret
  const quote = value[0];
  if (quote === '"' || quote === "'" || quote === '`') return `${name}${quote}${REDACTED}${quote}`;
  // An unquoted value is masked only when it is secret-shaped (a digit or a symbol in it): a plain word
  // after "api_key:" or "token:" is prose ("token: rotate weekly"), not a secret.
  return CODE_VALUE.test(value) || /^[A-Za-z]+$/.test(value) ? `${name}${value}` : `${name}${REDACTED}`;
}

export function redactText(text: string): string {
  let out = text.replace(PEM_BLOCK, REDACTED);
  for (const re of TOKEN_SHAPES) out = out.replace(re, REDACTED);
  out = out
    .replace(BEARER, `$1${REDACTED}`)
    .replace(URL_PASSWORD, `$1${REDACTED}@`)
    .replace(ASSIGNED_SECRET, maskAssigned)
    .replace(ENV_LINE, `$1${REDACTED}`)
    .replace(CARD_CANDIDATE, (m) => {
      const digits = m.replace(/[ -]/g, '');
      return digits.length >= 13 && digits.length <= 19 && luhnValid(digits) ? REDACTED : m;
    })
    .replace(USER_MENTION, '<@someone>');
  return out;
}

/** A copy of `value` with every string value redacted. Keys, numbers, booleans and nulls are kept. */
export function redactStrings<T>(value: T): T {
  if (typeof value === 'string') return redactText(value) as T;
  if (Array.isArray(value)) return value.map((v: unknown) => redactStrings(v)) as T;
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactStrings(v)])) as T;
  }
  return value;
}
