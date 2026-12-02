// The report-keys LLM provider (plan §13.1): answers each request from fixtures/llm-drafts, resolved
// against the request's real input, and records the call with its real requestKey so the fixture tools
// can name the LLM fixtures. A call with no draft fails as a missing fixture, as the fixture provider
// would (PC §4.11), so a report-keys run surfaces every gap instead of inventing an output.
import type { Variant } from '#shared/enums.ts';
import { LlmProviderError, type LlmProvider, type LlmRequest, type LlmResponse } from '../../../server/llm/providers/provider.ts';
import { DraftResolutionError, resolveDraft, type LlmDrafts, type RecordedLlmCall, type Scenario } from '../../../scripts/fixture-tools.ts';

export class DraftLlmProvider implements LlmProvider {
  readonly name = 'fake' as const;
  private variant: Variant = 'none';
  private readonly recorded: RecordedLlmCall[] = [];

  private readonly scenario: Scenario;
  private readonly drafts: LlmDrafts;

  constructor(scenario: Scenario, drafts: LlmDrafts) {
    this.scenario = scenario;
    this.drafts = drafts;
  }

  /** The harness sets the variant on every reset. */
  setVariant(variant: Variant): void {
    this.variant = variant;
  }

  calls(): readonly RecordedLlmCall[] {
    return [...this.recorded];
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    let resolved;
    try {
      resolved = resolveDraft(this.scenario, this.drafts, request.task, request.input, this.variant);
    } catch (error) {
      if (error instanceof DraftResolutionError) throw new LlmProviderError('missing_fixture', false, error.message);
      throw error;
    }
    this.recorded.push({
      task: request.task,
      requestKey: request.requestKey,
      promptVersion: request.promptVersion,
      model: request.model,
      input: request.input,
      variant: this.variant,
    });
    return { output: resolved.variantOutput ?? resolved.output, usage: { inputTokens: 0, outputTokens: 0 }, latencyMs: 0 };
  }
}
