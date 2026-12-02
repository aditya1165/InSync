// The seed loader: writes a validated baseline (shared/baseline.ts) into the empty app tables, with
// fixture times rebased on the reset time (FR-DM-05, FR-EV-04, A-7). Called only by reset, inside its
// transaction. Seeded observations count as checked at their observation time.
import { baselineSchema, type Baseline } from '#shared/baseline.ts';
import { fixtureTime, fixtureTs } from '#shared/fixtures/time.ts';
import { subjectIds } from './repos/read.ts';
import type { WriteRepo } from './repos/write.ts';

export class BaselineError extends Error {
  override readonly name = 'BaselineError';
}

/** Parse a baseline; throws BaselineError with zod's message when it doesn't match the frozen format. */
export function parseBaseline(input: unknown): Baseline {
  const parsed = baselineSchema.safeParse(input);
  if (!parsed.success) throw new BaselineError(`baseline does not match shared/baseline.ts: ${parsed.error.message}`);
  return parsed.data;
}

export function loadBaseline(write: WriteRepo, baseline: Baseline, resetAt: string): void {
  const at = (offset: number) => fixtureTime(resetAt, offset);
  const ts = (ref: string | { offsetMinutes: number; seq: number }) =>
    typeof ref === 'string' ? ref : fixtureTs(resetAt, ref);

  for (const c of baseline.components) {
    write.insertComponent({ id: c.id, name: c.name, mappingVersion: c.mappingVersion, at: resetAt });
    if (c.verified) {
      write.updateComponent(c.id, {
        mapping_status: 'verified',
        verified_by: c.verified.by,
        verified_at: at(c.verified.atOffsetMinutes),
        verified_version: c.mappingVersion,
      });
    }
    write.replacePaths(c.id, [...new Set(c.paths)]);
    write.replaceEndpoints(c.id, c.endpoints);
  }
  const tasksByComponent = new Map<string, number[]>();
  for (const tc of baseline.taskComponents) tasksByComponent.set(tc.componentId, [...(tasksByComponent.get(tc.componentId) ?? []), tc.taskId]);
  for (const [componentId, taskIds] of tasksByComponent) write.replaceTaskLinks(componentId, [...new Set(taskIds)]);

  const observationIds = new Map<string, number>();
  const nextNo = new Map<string, number>();
  for (const o of baseline.observations) {
    if (observationIds.has(o.key)) throw new BaselineError(`duplicate observation key ${o.key}`);
    const subject =
      o.kind === 'slack_thread'
        ? { kind: o.kind, id: subjectIds.thread(o.channelId, ts(o.root)) }
        : o.kind === 'pr'
          ? { kind: o.kind, id: subjectIds.pr(o.number) }
          : { kind: o.kind, id: subjectIds.component(o.componentId) };
    const no = (nextNo.get(`${subject.kind}:${subject.id}`) ?? 0) + 1;
    nextNo.set(`${subject.kind}:${subject.id}`, no);
    const observedAt = at(o.observedAtOffsetMinutes);
    const id = write.insertObservation({
      subjectKind: subject.kind,
      subjectId: subject.id,
      observationNo: no,
      fingerprint: o.fingerprint,
      messageDigests: o.kind === 'slack_thread' ? Object.fromEntries(o.messageDigests.map((m) => [ts(m.message), m.digest])) : null,
      prState: o.kind === 'pr' ? o.prState : null,
      baseRef: o.kind === 'pr' ? o.baseRef : null,
      referencedThreads: o.kind === 'pr' ? o.referencedThreads.map((r) => ({ channelId: r.channelId, rootTs: ts(r.root) })) : null,
      observedAt,
      lastCheckedAt: observedAt,
      deletedAt: null,
    });
    observationIds.set(o.key, id);
  }

  for (const d of baseline.decisions) {
    const seq = Number(d.id.slice('DEC-'.length));
    write.insertDecision({ id: d.id, seq, channelId: d.channelId, rootTs: ts(d.root), at: resetAt });
    const versions = [...d.versions].sort((a, b) => a.versionNo - b.versionNo);
    const idsByNo = new Map<number, number>();
    let previous: number | null = null;
    for (const v of versions) {
      const observationId = observationIds.get(v.observationKey);
      if (observationId === undefined) throw new BaselineError(`${d.id} v${v.versionNo}: unknown observation key ${v.observationKey}`);
      if (idsByNo.has(v.versionNo)) throw new BaselineError(`${d.id}: duplicate version ${v.versionNo}`);
      const persona = v.createdBy === 'person_reaffirm' ? d.human?.by : null;
      if (v.createdBy === 'person_reaffirm' && !persona) throw new BaselineError(`${d.id} v${v.versionNo}: a person_reaffirm version needs a human status`);
      const id = write.insertVersion({
        decisionId: d.id,
        versionNo: v.versionNo,
        summary: v.summary,
        aiStatus: v.aiStatus,
        evidence: v.evidence.map((e) => ({ ts: ts(e.message), role: e.role, digest: e.digest })),
        sourceObservationId: observationId,
        promptVersion: v.promptVersion,
        at: at(v.createdAtOffsetMinutes),
        createdBy: v.createdBy,
        createdByPersona: persona ?? null,
        // An AI re-read after the first version is a material change (it creates versions only then).
        materialChangeFrom: previous !== null && v.createdBy === 'ai_reread' ? previous : null,
      });
      idsByNo.set(v.versionNo, id);
      previous = id;
    }
    const human = d.human;
    const humanVersionId = human ? idsByNo.get(human.versionNo) : undefined;
    if (human && humanVersionId === undefined) throw new BaselineError(`${d.id}: human status binds unknown version ${human.versionNo}`);
    write.updateDecision(d.id, {
      current_version_id: previous,
      human_version_id: humanVersionId ?? null,
      human_status: human?.status ?? null,
      human_by: human?.by ?? null,
      human_at: human ? at(human.atOffsetMinutes) : null,
      superseded_by: human?.supersededBy ?? null,
    });
  }
  // Seeding is the baseline, not an edit: start every seeded row at version 1.
  for (const c of baseline.components) write.updateComponent(c.id, { version: 1 });
  for (const d of baseline.decisions) write.updateDecision(d.id, { version: 1 });
}
