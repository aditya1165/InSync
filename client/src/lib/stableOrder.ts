// D3: cards insert in relevance order (the server's order), but a card the person has expanded never
// moves. Pinned cards keep their index from the previous render; every other card fills the remaining
// slots in the server's order.
export function stableOrder(previous: readonly string[], next: readonly string[], pinned: ReadonlySet<string>): string[] {
  const present = new Set(next);
  const fixed = new Map<number, string>();
  previous.forEach((id, index) => {
    if (pinned.has(id) && present.has(id)) fixed.set(index, id);
  });
  const rest = next.filter((id) => ![...fixed.values()].includes(id));
  const out: string[] = [];
  for (let i = 0; out.length < next.length; i++) {
    const pin = fixed.get(i);
    if (pin !== undefined) out.push(pin);
    else if (rest.length > 0) out.push(rest.shift() as string);
    else if (i > previous.length + next.length) break;
  }
  return out;
}
