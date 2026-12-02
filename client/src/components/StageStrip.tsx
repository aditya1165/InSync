// The stage strip (design §5, D3): each stage's label, the active one marked as the current step. It
// stays until the run is done.
import type { RunSnapshot } from '#shared/dto/runs.ts';
import { formatLabel } from '#shared/vocabulary.ts';
import { t } from '../lib/text.ts';
import { Icon } from './Icon.tsx';

export function StageStrip({ stages }: { stages: RunSnapshot['stages'] }) {
  return (
    <ol className="stage-strip">
      {stages.map((stage) => {
        const name = formatLabel(stage.label);
        return (
          <li key={stage.name} className={`stage stage--${stage.status}`} aria-current={stage.status === 'running' ? 'step' : undefined}>
            {stage.status === 'done' ? <Icon name="check" /> : stage.status === 'running' ? <Icon name="loader" spin /> : stage.status === 'failed' ? <Icon name="x" /> : <Icon name="circle" />}
            {stage.status === 'done' ? (
              <>
                <span aria-hidden="true">{name}</span>
                <span className="sr-only">{t('live.stage_done', { stage: name })}</span>
              </>
            ) : (
              <span>{name}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
