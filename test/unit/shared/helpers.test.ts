// canonicalJson (behind requestKey and the fact key) and evidence-ref encoding.
import { describe, expect, it } from 'vitest';
import { canonicalJson } from '#shared/canonical.ts';
import { decodeEvidenceRef, encodeEvidenceRef, type EvidenceRef } from '#shared/evidence.ts';

describe('canonicalJson', () => {
  it('sorts keys at every depth and keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, 1], c: null } })).toBe('{"a":{"c":null,"d":[3,1]},"b":1}');
  });

  it('drops undefined properties like JSON does', () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it('rejects values with no stable JSON form', () => {
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(/non-finite/);
    expect(() => canonicalJson({ a: new Date(0) })).toThrow(/plain objects/);
    expect(() => canonicalJson({ a: () => 1 })).toThrow(/unsupported/);
  });
});

describe('evidence refs', () => {
  const refs: EvidenceRef[] = [
    { kind: 'slack_msg', channel: 'C0SAMPLE01', ts: '1764400000.000100' },
    { kind: 'slack_thread', channel: 'C0SAMPLE01', rootTs: '1764400000.000100' },
    { kind: 'pr', number: 12 },
    { kind: 'pr_hunk', number: 12, headSha: 'a'.repeat(40), path: 'api/contract.yaml', hunkIndex: 1 },
    { kind: 'file_lines', path: 'src/ä.tsx', sha: 'b'.repeat(40), start: 3, end: 5 },
    { kind: 'contract_op', sha: 'c'.repeat(40), method: 'GET', path: '/samples/{id}' },
  ];

  it.each(refs)('round-trips $kind as a URL-safe segment', (ref) => {
    const encoded = encodeEvidenceRef(ref);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeEvidenceRef(encoded)).toEqual(ref);
  });

  it('encodes key order independently', () => {
    expect(encodeEvidenceRef({ number: 12, kind: 'pr' } as EvidenceRef)).toBe(encodeEvidenceRef({ kind: 'pr', number: 12 }));
  });

  it('accepts only the canonical encoding: other key orders and unknown keys decode to null', () => {
    const b64 = (s: string) => Buffer.from(s).toString('base64url');
    expect(decodeEvidenceRef(b64('{"kind":"pr","number":12}'))).toEqual({ kind: 'pr', number: 12 });
    expect(decodeEvidenceRef(b64('{"number":12,"kind":"pr"}'))).toBeNull();
    expect(decodeEvidenceRef(b64('{"kind":"pr","number":12,"x":1}'))).toBeNull();
  });

  it('rejects an inverted line range', () => {
    const b64 = (s: string) => Buffer.from(s).toString('base64url');
    expect(decodeEvidenceRef(b64(`{"end":10,"kind":"file_lines","path":"a.ts","sha":"${'a'.repeat(40)}","start":50}`))).toBeNull();
  });

  it('returns null for anything that is not an encoded ref', () => {
    expect(decodeEvidenceRef('not base64!')).toBeNull();
    expect(decodeEvidenceRef(Buffer.from('{"kind":"file","path":"/etc/passwd"}').toString('base64url'))).toBeNull();
    expect(decodeEvidenceRef(Buffer.from('{"kind":"file_lines","path":"../x","sha":"' + 'a'.repeat(40) + '","start":1,"end":1}').toString('base64url'))).toBeNull();
  });
});
