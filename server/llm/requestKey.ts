// requestKey(task, inputs): request identity for the live cache, fixture lookup and planted variants
// (design §7, C11, INV-25). Fixture files are named by it: fixtures/llm/<task>/<requestKey>.json.
// SHA-256 over the canonical JSON of {task, promptVersion, model, input}: key order never matters,
// array order does. A prompt-version bump therefore changes every key of that task, deterministically.
import { createHash } from 'node:crypto';
import { canonicalJson } from '#shared/canonical.ts';
import type { LlmTask } from '#shared/enums.ts';

/** Bump only if the key derivation itself changes (every fixture would need renaming). */
const KEY_FORMAT = 'caac-request-key/1';

export interface RequestKeyParts {
  readonly task: LlmTask;
  readonly promptVersion: string;
  readonly model: string;
  /** The task's input data block (shared/llm/schemas.ts), after redaction and pseudonymization. */
  readonly input: unknown;
}

export function requestKey(parts: RequestKeyParts): string {
  const payload = canonicalJson({
    format: KEY_FORMAT,
    task: parts.task,
    promptVersion: parts.promptVersion,
    model: parts.model,
    input: parts.input,
  });
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}
