// Thrown by a rules stub until WP2 implements it. (rules/ imports nothing internal, design §3.)
export function notImplemented(what: string, wp: string): never {
  throw new Error(`${what} is not implemented yet (${wp})`);
}
