// The clock every module receives from the composition root. sources/ owns the real and fake
// implementations (design §3); this type lets commands and queries take a clock without importing
// sources/. Times are ISO-8601 UTC (design §4).
export interface Clock {
  /** The current time as an ISO-8601 UTC string. */
  now(): string;
}
