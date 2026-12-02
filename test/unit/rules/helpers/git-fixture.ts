// A throwaway Git repository built at test time with the `git` CLI (plan §9: "a Git fixture built at
// test time by the git CLI in a temporary folder"). No network, no global or system Git config.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ContractFileEntry } from '../../../../server/rules/contractDiff.ts';

const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
};

export class GitFixture {
  readonly dir: string;

  private constructor(dir: string) {
    this.dir = dir;
  }

  static init(): GitFixture {
    const fixture = new GitFixture(mkdtempSync(join(tmpdir(), 'caac-wp2-')));
    fixture.git('init', '-q', '-b', 'main');
    return fixture;
  }

  git(...args: string[]): string {
    return execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: this.dir, encoding: 'utf8', env: ENV });
  }

  write(path: string, content: string): void {
    mkdirSync(dirname(join(this.dir, path)), { recursive: true });
    writeFileSync(join(this.dir, path), content);
  }

  commitAll(message: string): string {
    this.git('add', '-A');
    this.git('commit', '-q', '-m', message);
    return this.rev('HEAD');
  }

  rev(ref: string): string {
    return this.git('rev-parse', ref).trim();
  }

  show(ref: string, path: string): string {
    return this.git('show', `${ref}:${path}`);
  }

  /** GitHub's `patch` field: bare `@@` hunks (no diff, index, --- or +++ headers) and no trailing newline. */
  patch(from: string, to: string, path: string): string {
    const lines = this.git('diff', '--no-color', '--no-ext-diff', '--no-renames', '-U3', from, to, '--', path).split('\n');
    const body = lines.slice(lines.findIndex((l) => l.startsWith('@@')));
    while (body.length > 0 && body[body.length - 1] === '') body.pop();
    return body.join('\n');
  }

  /** The PR files entry GitHub reports for `path`: line counts from `--numstat`, the bare patch. */
  fileEntry(from: string, to: string, path: string): ContractFileEntry {
    const [additions, deletions] = this.git('diff', '--numstat', '--no-renames', from, to, '--', path).trim().split(/\s+/);
    return { status: 'modified', additions: Number(additions), deletions: Number(deletions), patch: this.patch(from, to, path) };
  }

  cleanup(): void {
    rmSync(this.dir, { recursive: true, force: true });
  }
}
