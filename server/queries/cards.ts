// Card IDs: stable per persona × task × PR × component, so an expanded card never moves (D3). The
// pipeline builds its saved view from these, and queries parse them back (R2-8).

export const cardIdFor = (prNumber: number, componentId: string): string => `impact:${prNumber}:${componentId}`;
export const limitedCardIdFor = (taskId: number): string => `limited:${taskId}`;

export type ParsedCardId = { kind: 'impact'; prNumber: number; componentId: string } | { kind: 'limited'; taskId: number };

export function parseCardId(cardId: string): ParsedCardId | null {
  const impact = /^impact:([1-9][0-9]*):([a-z0-9][a-z0-9_-]{0,63})$/.exec(cardId);
  if (impact) return { kind: 'impact', prNumber: Number(impact[1]), componentId: impact[2]! };
  const limited = /^limited:([1-9][0-9]*)$/.exec(cardId);
  return limited ? { kind: 'limited', taskId: Number(limited[1]) } : null;
}
import type { Card } from '#shared/dto/cards.ts';

export function applyDroppedExplanation(card: Card, dropped: ReadonlySet<number>): Card {
  if (card.kind !== 'impact' || !dropped.has(card.impact.assessmentId)) return card;
  return { ...card, impact: { ...card.impact, explanation: { state: 'dropped', text: null } } };
}
