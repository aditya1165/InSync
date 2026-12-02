// D3 / §14.25 (logic half): cards insert in relevance order, but a card the person expanded never moves.
import { describe, expect, it } from 'vitest';
import { stableOrder } from './stableOrder.ts';

describe('stableOrder (D3)', () => {
  it('follows the server order when nothing is expanded', () => {
    expect(stableOrder(['b'], ['a', 'b', 'c'], new Set())).toEqual(['a', 'b', 'c']);
  });

  it('keeps an expanded card at its index when a higher-ranked card arrives above it', () => {
    expect(stableOrder(['b'], ['a', 'b'], new Set(['b']))).toEqual(['b', 'a']);
  });

  it('fills the other slots in relevance order around a pinned card', () => {
    expect(stableOrder(['a', 'c'], ['b', 'a', 'c'], new Set(['c']))).toEqual(['b', 'c', 'a']);
  });

  it('keeps several pinned cards where they were', () => {
    expect(stableOrder(['x', 'y'], ['a', 'b', 'x', 'y'], new Set(['x', 'y']))).toEqual(['x', 'y', 'a', 'b']);
  });

  it('drops a pinned card that is no longer in the result', () => {
    expect(stableOrder(['b', 'c'], ['a', 'c'], new Set(['b']))).toEqual(['a', 'c']);
  });

  it('adds new cards that do not collide with pinned slots in server order', () => {
    expect(stableOrder([], ['a', 'b'], new Set(['b']))).toEqual(['a', 'b']);
  });
});
