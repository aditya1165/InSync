// Every string the client shows comes from shared/vocabulary (NFR-TR-03, INV-15): either a server-sent
// LabelRef or a key looked up here. The client has no copy of its own.
import type { LabelRef, PlaceholderOf, VocabularyKey, VocabularyParams } from '#shared/vocabulary.ts';
import { VOCABULARY, formatLabel, label } from '#shared/vocabulary.ts';

/** Text of a vocabulary entry, with its typed placeholders filled. */
export function t<K extends VocabularyKey>(key: K, ...params: [PlaceholderOf<K>] extends [never] ? [] : [VocabularyParams<K>]): string {
  return formatLabel(label(key, ...params));
}

/** Text of a vocabulary entry chosen at run time (entries without placeholders). */
export function tk(key: VocabularyKey): string {
  return formatLabel({ key, params: {} });
}

export function text(ref: LabelRef): string {
  return formatLabel(ref);
}

export function isVocabularyKey(key: string): key is VocabularyKey {
  return Object.hasOwn(VOCABULARY, key);
}

export { label };
export type { LabelRef, VocabularyKey };
