// The external-$ref walk (design §6 parsing; R2-5, V-20, INV-30). Pure.
//
// swagger-parser with {resolve: {external: false}} leaves external $refs in place without an error
// (docs/experiments/wp2-spike.md), so after parsing the rules walk the document: any $ref that doesn't
// start with "#/" makes the contract "Impact uncertain" ("the contract references an external file").

/** Every `$ref` value in the document that doesn't start with `#/`, in discovery order, once each. Cycle-safe. */
export function findExternalRefs(doc: unknown): string[] {
  const found = new Set<string>();
  const visited = new Set<object>();
  const stack: unknown[] = [doc];
  while (stack.length > 0) {
    const node = stack.pop();
    if (typeof node !== 'object' || node === null || visited.has(node)) continue;
    visited.add(node);
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
      continue;
    }
    const record = node as Record<string, unknown>;
    if (typeof record.$ref === 'string' && !record.$ref.startsWith('#/')) found.add(record.$ref);
    const values = Object.values(record);
    for (let i = values.length - 1; i >= 0; i--) stack.push(values[i]);
  }
  return [...found];
}
