// Component-test helpers (plan §2.1 component layer: Testing Library + axe on jsdom). Importing this
// module registers the per-test cleanup.
import { cleanup, configure, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router';
import { afterEach } from 'vitest';
import type { Api } from '../api/types.ts';
import { App } from '../app/App.tsx';

// The default 1 s wait is too tight when the whole component layer runs in parallel jsdom workers.
configure({ asyncUtilTimeout: 3000 });

afterEach(() => cleanup());

export function renderApp(api: Api, path = '/catchup') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App api={api} pollMs={1} />
    </MemoryRouter>,
  );
}

/** axe on jsdom. Colour contrast needs real layout, so it runs on the token table instead (tokens.test) and in E2E. */
export async function axeViolations(node: Element = document.body): Promise<string[]> {
  const result = await axe.run(node, { rules: { 'color-contrast': { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
}

/** Every message the polite live region has announced so far (D9 item 4). */
export function announcements(): string[] {
  const region = document.querySelector('[data-live-region]');
  return region ? [...region.children].map((c) => c.textContent ?? '') : [];
}

/** The element that contains the given text, as an exact match. */
export function byText(text: string): HTMLElement {
  return screen.getByText(text, { exact: true });
}

/** a precedes b in document order. */
export function precedes(a: Node, b: Node): boolean {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

export async function settled(check: () => void): Promise<void> {
  await waitFor(check, { timeout: 3000 });
}
