// NFR-TR-03 / INV-15: the client renders labels only from shared/vocabulary (or server data). This scans
// the app code (not tests, not the fake API's sample data) for copy of its own: JSX text with letters,
// string literals as JSX children, and literal accessible-name or placeholder attributes.
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const sources = import.meta.glob(['../**/*.tsx', '!../**/*.test.tsx', '!../test/**', '!../api/fake/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const TEXT_ATTRIBUTES = new Set(['aria-label', 'title', 'placeholder', 'alt', 'aria-valuetext', 'aria-roledescription']);
const LETTERS = /[A-Za-z]/;

function findCopy(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) && LETTERS.test(node.text)) found.push(`text "${node.text.trim()}"`);
    if (ts.isJsxExpression(node) && node.expression && ts.isStringLiteralLike(node.expression) && ts.isJsxElement(node.parent) && LETTERS.test(node.expression.text)) {
      found.push(`child "${node.expression.text}"`);
    }
    if (ts.isJsxAttribute(node) && TEXT_ATTRIBUTES.has(node.name.getText()) && node.initializer) {
      const init = node.initializer;
      const literal = ts.isStringLiteral(init) ? init : ts.isJsxExpression(init) && init.expression && ts.isStringLiteralLike(init.expression) ? init.expression : null;
      if (literal && LETTERS.test(literal.text)) found.push(`${node.name.getText()}="${literal.text}"`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found.map((f) => `${file}: ${f}`);
}

describe('no UI copy outside shared/vocabulary', () => {
  it('scans the app code', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(10);
  });

  it('app code has no JSX text, literal children or literal accessible names', () => {
    expect(Object.entries(sources).flatMap(([file, text]) => findCopy(file, text))).toEqual([]);
  });

  it('the scanner catches copy (self-check)', () => {
    expect(findCopy('x.tsx', 'const a = <p title="Hi">Hello {"there"}</p>;')).toHaveLength(3);
  });
});
