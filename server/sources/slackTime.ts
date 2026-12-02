// Slack timestamps ("1700000000.000100": whole seconds, then six digits that make the ts unique within
// a channel) and their conversion to and from ISO-8601 UTC. Port windows, cursor positions and message
// IDs are Slack ts strings; run windows are ISO times (design §4).

const TS = /^(\d{10})\.(\d{6})$/;
const DAY_MS = 24 * 3600 * 1000;

function parts(ts: string): [number, number] {
  const match = TS.exec(ts);
  if (!match) throw new TypeError(`not a Slack ts: ${ts}`);
  return [Number(match[1]), Number(match[2])];
}

function ms(iso: string): number {
  const value = Date.parse(iso);
  if (Number.isNaN(value)) throw new TypeError(`not an ISO time: ${iso}`);
  return value;
}

/** The Slack ts at an ISO time (microseconds from the milliseconds). */
export function isoToSlackTs(iso: string): string {
  const value = ms(iso);
  const seconds = Math.floor(value / 1000);
  const micros = (value - seconds * 1000) * 1000;
  return `${seconds}.${String(micros).padStart(6, '0')}`;
}

/** The ISO time of a Slack ts (millisecond precision). */
export function slackTsToIso(ts: string): string {
  const [seconds, micros] = parts(ts);
  return new Date(seconds * 1000 + Math.floor(micros / 1000)).toISOString();
}

/** Orders two Slack ts strings: negative when a is earlier. */
export function compareSlackTs(a: string, b: string): number {
  const [as, am] = parts(a);
  const [bs, bm] = parts(b);
  return as !== bs ? as - bs : am - bm;
}

/** An ISO time moved by a whole number of days (negative = earlier). */
export function addDays(iso: string, days: number): string {
  return new Date(ms(iso) + days * DAY_MS).toISOString();
}

/** The ts one microsecond earlier (turns an exclusive upper bound into the port's inclusive one). */
export function previousSlackTs(ts: string): string {
  const [seconds, micros] = parts(ts);
  return micros > 0 ? `${seconds}.${String(micros - 1).padStart(6, '0')}` : `${seconds - 1}.999999`;
}

/** Throws unless `ts` is a Slack ts. */
export function assertSlackTs(ts: string): void {
  parts(ts);
}
