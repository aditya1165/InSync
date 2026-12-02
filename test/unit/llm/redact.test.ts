// E-7 / NFR-PR-02: every planted secret pattern from PC §4.12 is masked before any model call, while
// field and identifier names are kept. Every secret-shaped string is assembled at runtime, so the
// source holds no token-shaped literal (a gitleaks scan before publishing stays clean).
import { describe, expect, it } from 'vitest';
import { REDACTED, redactStrings, redactText } from '../../../server/llm/redact.ts';

const join = (...parts: string[]) => parts.join('');

/** [label, secret, text that carries it] */
const PLANTED: Array<[string, string, string]> = [
  ['Slack bot token', join('xox', 'b-1234567890-abcdefghij'), 'token is SECRET, use it'],
  ['Slack app token', join('xap', 'p-1-A0123456789-abcdef'), 'app token SECRET here'],
  ['GitHub classic PAT', join('gh', 'p_abcdefghijklmnopqrstuvwxyz0123'), 'export it as SECRET for CI'],
  ['GitHub fine-grained PAT', join('github', '_pat_11ABCDEFG0123456789_abcdefghij'), 'PAT: SECRET'],
  ['GitHub OAuth token', join('gh', 'o_abcdefghijklmnopqrstuvwxyz0123'), 'oauth SECRET'],
  ['OpenAI key', join('s', 'k-proj-abcdefghijklmnopqrstuv'), 'the key SECRET works'],
  ['AWS access key ID', join('AK', 'IAABCDEFGHIJKLMNOP'), 'aws id SECRET in prod'],
  ['JWT', join('eyJhbGciOiJIUzI1NiJ9', '.eyJzdWIiOiIxMjM0NTY3ODkwIn0', '.abcdefghijklmnop'), 'session SECRET expired'],
  ['bearer token', join('abcdef0123456789', 'ABCDEF'), 'Authorization: Bearer SECRET'],
  ['URL password', join('s3cr3t', 'Passw0rd'), 'clone https://deploy:SECRET@git.example.com/repo.git'],
  ['password (key: value)', join('hunter', '2-staging'), `the ${join('pass', 'word')}: SECRET for staging`],
  ['password (key=value)', join('Tr0ub4dor', '&3x'), `db ${join('pass', 'word')}=SECRET`],
  ['quoted api_key value', join('live-', '9f8e7d6c5b4a'), `{"api_key": "SECRET", "plan": "pro"}`],
  ['client secret', join('cs_', '0123456789abcdef'), `client_${join('sec', 'ret')} = 'SECRET'`],
  ['env-file value', join('postgres://app:', 'pw123@db.internal/app'), 'DATABASE_URL=SECRET'],
  ['exported env value', join('abc123', 'def456'), `export STRIPE_${join('KE', 'Y')}=SECRET`],
  ['card number (spaces)', ['4111', '1111', '1111', '1111'].join(' '), 'card SECRET exp 12/29'],
  ['card number (dashes)', ['5555', '5555', '5555', '4444'].join('-'), 'test card SECRET'],
  ['card number (plain)', ['3782', '822463', '10005'].join(''), 'amex SECRET'],
];

describe('redactText masks every planted secret (E-7, NFR-PR-02)', () => {
  it.each(PLANTED)('%s', (_label, secret, template) => {
    const text = template.replace('SECRET', secret);
    const out = redactText(text);
    expect(out).not.toContain(secret);
    expect(out).toContain(REDACTED);
  });

  it('masks a whole PEM private-key block', () => {
    const begin = join('-----BEGIN RSA PRIVATE', ' KEY-----');
    const end = join('-----END RSA PRIVATE', ' KEY-----');
    const body = join('MIIEowIBAAKCAQEA', 'q7BFUAMPLEbodyLINE');
    const out = redactText(`key:\n${begin}\n${body}\n${end}\nthanks`);
    expect(out).not.toContain(body);
    expect(out).not.toContain(begin);
    expect(out).toContain(REDACTED);
    expect(out).toContain('thanks');
  });

  it('keeps the field names next to a masked value', () => {
    const secret = join('live-', '9f8e7d6c5b4a');
    expect(redactText(`api_key: "${secret}"`)).toBe(`api_key: "${REDACTED}"`);
    expect(redactText(`OPENAI_API_${join('KE', 'Y')}=${secret}`)).toBe(`OPENAI_API_${join('KE', 'Y')}=${REDACTED}`);
    expect(redactText(`"x-api-key": "${secret}"`)).toBe(`"x-api-key": "${REDACTED}"`);
  });

  it('masks env-file values inside a numbered excerpt line and a diff line', () => {
    const secret = join('abc123', 'def456');
    const key = `STRIPE_${join('KE', 'Y')}`;
    expect(redactText(`12| ${key}=${secret}`)).toBe(`12| ${key}=${REDACTED}`);
    expect(redactText(`+${key}=${secret}`)).toBe(`+${key}=${REDACTED}`);
    expect(redactText(`-  ${key}=${secret}`)).toBe(`-  ${key}=${REDACTED}`);
  });

  it('keeps the words around a masked value', () => {
    const out = redactText(`please rotate ${join('gh', 'p_abcdefghijklmnopqrstuvwxyz0123')} today`);
    expect(out).toBe(`please rotate ${REDACTED} today`);
  });

  it('is idempotent', () => {
    const text = `api_key: "${join('live-', '9f8e7d6c5b4a')}" and ${join('s', 'k-proj-abcdefghijklmnopqrstuv')}`;
    expect(redactText(redactText(text))).toBe(redactText(text));
  });
});

describe('redactText keeps identifiers and ordinary code (E-7: "api_key field names kept")', () => {
  it.each([
    'api_key',
    'apiKey',
    'profile.user_name',
    'useUserProfile',
    'sk',
    'xoxo',
    'skeleton-loader',
    'AKIA',
    'max_tokens: 400',
    'token_count = 12',
    'password: string',
    'const token = useAuthToken();',
    'secret: { type: string }',
    'components:\n  schemas:\n    Account:\n      properties:\n        api_key:\n          type: string',
    'Order 4111 shipped',
    'ts 1700000000.000100',
    'see PR #42 and DEC-3',
    // #8 (review): prose after a secret-ish name is not a secret value
    'api_key: rename accountId to accountKey',
    'token: rotate weekly',
    'password = required',
  ])('%s', (text) => {
    expect(redactText(text)).toBe(text);
  });
});

describe('redactText masks Slack user mentions (real user IDs never reach a request)', () => {
  it('replaces <@U…> and <@U…|name> with a neutral mention', () => {
    const out = redactText('ping <@UTEST00002> and <@WTEST00009|bea>');
    expect(out).not.toMatch(/UTEST00002|WTEST00009|bea/);
    expect(out).toContain('<@');
  });

  it('leaves pseudonym mentions alone', () => {
    expect(redactText('thanks <@M2>')).toBe('thanks <@M2>');
  });
});

describe('redactStrings', () => {
  it('masks every string value at any depth and keeps keys, numbers and nulls', () => {
    const secret = join('s', 'k-proj-abcdefghijklmnopqrstuv');
    const input = { a: [{ text: `key ${secret}`, n: 3, v: null }], api_key: 'plain-label', nested: { deeper: [secret] } };
    const out = redactStrings(input);
    expect(JSON.stringify(out)).not.toContain(secret);
    expect(out.a[0]?.n).toBe(3);
    expect(out.a[0]?.v).toBeNull();
    expect(Object.keys(out)).toEqual(['a', 'api_key', 'nested']);
    expect(out.api_key).toBe('plain-label');
  });

  it('does not mutate its argument', () => {
    const secret = join('s', 'k-proj-abcdefghijklmnopqrstuv');
    const input = { text: secret };
    redactStrings(input);
    expect(input.text).toBe(secret);
  });
});
