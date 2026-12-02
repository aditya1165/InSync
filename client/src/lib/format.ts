// Date and time values for vocabulary placeholders ({date}, {time}, {when}), in the browser's time
// zone. The formats follow the design's examples ("Nov 26", "14:02", "Tomorrow 9:00").
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function fmtDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

export function fmtTime(iso: string): string {
  return timeFormat.format(new Date(iso));
}

/** "Nov 30 09:00": a reminder time, for "Reminder set for {when}" and the caught-up summary. */
export function fmtWhen(iso: string): string {
  return `${fmtDate(iso)} ${fmtTime(iso)}`;
}

/** "#a and #b": a list of channel names, joined by the locale's list format (no copy of our own). */
export function fmtChannels(names: readonly string[]): string {
  return new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(names.map((n) => `#${n}`));
}

/** The browser's IANA time zone: "Tomorrow 9:00" means 09:00 there (design §9 item 7). */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
