// §13.2 design tokens (D8) and the contrast rule ("all text colours are at least 4.5:1 on white"), plus
// D9 item 2's focus ring. jsdom has no layout, so colour contrast is checked here on the token table;
// the in-browser axe contrast check runs in E2E (awaits WP5 5.G).
import { describe, expect, it } from 'vitest';

// Vitest replaces CSS imports (even ?raw) with empty strings, so the test reads the files from disk.
const fsModule = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as { readFileSync: (path: string, encoding: 'utf8') => string };
const here = (import.meta as ImportMeta & { dirname: string }).dirname;
const tokensCss = readFileSync(`${here}/tokens.css`, 'utf8');
const appCss = readFileSync(`${here}/app.css`, 'utf8');

function block(selector: RegExp): Map<string, string> {
  const body = selector.exec(tokensCss)?.[1] ?? '';
  return new Map([...body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1] as string, (m[2] as string).trim()]));
}

/** Light tokens (`:root`), or Dark: the light table overridden by `:root[data-theme="dark"]` (UI-R1). */
function tokens(theme: 'light' | 'dark' = 'light'): Map<string, string> {
  const light = block(/:root\s*{([^}]*)}/);
  return theme === 'light' ? light : new Map([...light, ...block(/:root\[data-theme="dark"\]\s*{([^}]*)}/)]);
}

function luminance(hex: string): number {
  const n = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (r as number) + 0.7152 * (g as number) + 0.0722 * (b as number);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// The UI re-skin table (docs/plans/ui-reskin-option1.md §5; amendments UI-R1…R4 to design §13.2).
const EXPECTED = {
  light: { '--page': '#F3F7FB', '--bg': '#FFFFFF', '--surface': '#F3F8FB', '--border': '#D8E5EE', '--title': '#152F45', '--text': '#243D52', '--text-muted': '#4F677B', '--accent': '#0A6F96', '--ok': '#087C55', '--warn': '#995500', '--danger': '#B91C1C' },
  dark: { '--page': '#05080F', '--bg': '#0A1122', '--surface': '#0D162A', '--border': '#1A2947', '--title': '#F8FAFC', '--text': '#E2E8F0', '--text-muted': '#94A3B8', '--accent': '#00F2FE', '--ok': '#34D399', '--warn': '#FBBF24', '--danger': '#F87171' },
} as const;
const THEMES = ['light', 'dark'] as const;

describe('design tokens (§13.2 as amended by the UI re-skin)', () => {
  it.each(THEMES)('defines the %s colours with their exact values', (theme) => {
    const t = tokens(theme);
    for (const [name, value] of Object.entries(EXPECTED[theme])) expect(t.get(name)?.toUpperCase(), name).toBe(value);
  });

  it('defines the spacing scale, radii and shadow tokens', () => {
    const t = tokens();
    expect([1, 2, 3, 4, 5, 6].map((i) => t.get(`--space-${i}`))).toEqual(['4px', '8px', '12px', '16px', '24px', '32px']);
    expect(t.get('--radius-control')).toBe('9px');
    expect(t.get('--radius-card')).toBe('14px');
    for (const theme of THEMES) for (const name of ['--shadow-card', '--shadow-soft', '--shadow-popover']) expect(tokens(theme).get(name), `${theme} ${name}`).toBeTruthy();
  });

  it('uses IBM Plex Sans 16/1.5 for the UI and IBM Plex Mono 14px with tabular numerals for code', () => {
    const t = tokens();
    expect(t.get('--font-ui')).toMatch(/^'IBM Plex Sans'/);
    expect(t.get('--font-code')).toMatch(/^'IBM Plex Mono'/);
    expect(t.get('--font-size-body')).toBe('16px');
    expect(t.get('--line-height-body')).toBe('1.5');
    expect(t.get('--font-size-code')).toBe('14px');
    expect(t.get('--font-size-small')).toBe('14px');
    expect([t.get('--font-size-h2'), t.get('--font-size-h1')]).toEqual(['20px', '36px']);
    expect(appCss).toMatch(/font-variant-numeric:\s*tabular-nums/);
  });

  // Every text colour is at least 4.5:1 on every surface it can sit on, in both themes.
  const TEXT = ['--title', '--text', '--text-muted', '--text-faint', '--accent', '--ok', '--warn', '--danger', '--slack'];
  const SURFACES = ['--page', '--bg', '--surface', '--selected', '--code-bg', '--ok-tint', '--warn-tint', '--danger-tint', '--accent-tint', '--slack-tint', '--notice-bg', '--info-bg'];
  const PAIRS = THEMES.flatMap((theme) => TEXT.flatMap((fg) => SURFACES.map((bg) => [theme, fg, bg] as const)));
  it.each(PAIRS)('%s: %s on %s is at least 4.5:1', (theme, fg, bg) => {
    const t = tokens(theme);
    expect(contrast(t.get(fg) as string, t.get(bg) as string)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(THEMES.flatMap((theme) => ['--diff-add', '--diff-remove', '--highlight'].flatMap((bg) => ['--title', '--text', '--text-faint'].map((fg) => [theme, fg, bg] as const))))('%s: %s on %s is at least 4.5:1', (theme, fg, bg) => {
    const t = tokens(theme);
    expect(contrast(t.get(fg) as string, t.get(bg) as string)).toBeGreaterThanOrEqual(4.5);
  });

  it('puts readable text on filled accent controls (light: solid accent; dark: both gradient ends)', () => {
    expect(contrast(tokens('light').get('--on-accent') as string, tokens('light').get('--accent') as string)).toBeGreaterThanOrEqual(4.5);
    const dark = tokens('dark');
    for (const end of (dark.get('--accent-fill') ?? '').match(/#[0-9A-Fa-f]{6}/g) ?? []) expect(contrast(dark.get('--on-accent') as string, end)).toBeGreaterThanOrEqual(4.5);
  });

  it('draws a visible focus ring: 2px --accent outline with a 2px offset (D9 item 2)', () => {
    const rule = /:focus-visible\s*{([^}]*)}/.exec(appCss)?.[1] ?? '';
    expect(rule).toMatch(/outline:\s*2px solid var\(--accent\)/);
    expect(rule).toMatch(/outline-offset:\s*2px/);
  });

  it('uses shadows only through the shadow tokens', () => {
    const shadows = [...appCss.matchAll(/box-shadow:\s*([^;]+);/g)].map((m) => m[1]);
    expect(shadows.length).toBeGreaterThan(0);
    expect(shadows.every((s) => /^(var\(--(shadow-[a-z]+|accent-glow|glow-soft)\)|none)$/.test(s as string))).toBe(true);
  });
});
