// The merge gate (plan §2.2): typecheck → lint → dependency rules → unit → command → golden → API →
// architecture → component → E2E (only once e2e/ has specs), then the open-todo counts per tag.
// It stops at the first failing step. Run with `npm run gate`.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();

/** Directories never scanned: dependencies, and the deliberately bad import samples. */
const SKIPPED = new Set([join(root, 'node_modules'), join(root, 'test', 'arch', 'samples')]);

function filesUnder(dir: string, match: (path: string) => boolean): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return []; // missing, unreadable or removed mid-scan
  }
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name);
    if (SKIPPED.has(path) || entry.name === 'node_modules') return [];
    if (entry.isDirectory()) return filesUnder(path, match);
    return entry.isFile() && match(path) ? [path] : [];
  });
}

const hasE2eSpecs = filesUnder(join(root, 'e2e'), (p) => p.endsWith('.spec.ts')).length > 0;

const steps: Array<{ name: string; script: string; skip?: string }> = [
  { name: 'typecheck', script: 'typecheck' },
  { name: 'lint', script: 'lint' },
  { name: 'dependency rules', script: 'deps' },
  { name: 'unit', script: 'test:unit' },
  { name: 'command', script: 'test:commands' },
  { name: 'golden', script: 'test:golden' },
  { name: 'API', script: 'test:api' },
  { name: 'architecture', script: 'test:arch' },
  { name: 'component', script: 'test:component' },
  { name: 'E2E', script: 'test:e2e', ...(hasE2eSpecs ? {} : { skip: 'no specs in e2e/ yet (WP5 tier 5.G)' }) },
];

const results: Array<{ name: string; outcome: string }> = [];
for (const step of steps) {
  if (step.skip) {
    results.push({ name: step.name, outcome: `skipped: ${step.skip}` });
    continue;
  }
  process.stdout.write(`\n=== gate: ${step.name} (npm run ${step.script}) ===\n`);
  const run = spawnSync('npm', ['run', '--silent', step.script], { stdio: 'inherit', cwd: root });
  if (run.status !== 0) {
    results.push({ name: step.name, outcome: 'FAILED' });
    report();
    process.exit(run.status ?? 1);
  }
  results.push({ name: step.name, outcome: 'passed' });
}
report();

function report(): void {
  process.stdout.write('\n=== gate summary ===\n');
  for (const r of results) process.stdout.write(`  ${r.name.padEnd(18)} ${r.outcome}\n`);
  const todos = countTodos();
  process.stdout.write('\n=== open todos by tag (plan §2.1: a WP is not accepted while a todo tagged with it remains) ===\n');
  if (todos.size === 0) process.stdout.write('  none\n');
  for (const [tag, files] of [...todos].sort()) {
    process.stdout.write(`  ${tag.padEnd(14)} ${files.length}\n`);
  }
}

function countTodos(): Map<string, string[]> {
  const testFiles = [
    ...filesUnder(join(root, 'test'), (p) => /\.test\.tsx?$/.test(p)),
    ...filesUnder(join(root, 'client', 'src'), (p) => /\.test\.tsx?$/.test(p)),
    ...filesUnder(join(root, 'e2e'), (p) => p.endsWith('.spec.ts')),
  ];
  const byTag = new Map<string, string[]>();
  const pattern = /\b(?:it|test)\.todo\(\s*['"`]\[(awaits [A-Za-z0-9.-]+)\]/g;
  for (const file of testFiles) {
    for (const match of readFileSync(file, 'utf8').matchAll(pattern)) {
      const tag = `[${match[1]}]`;
      byTag.set(tag, [...(byTag.get(tag) ?? []), relative(root, file)]);
    }
  }
  return byTag;
}
