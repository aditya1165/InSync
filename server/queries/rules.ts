// The rules/ functions item DTOs use, handed to store/itemState: the same ones commands hand over, so the
// API and the UI derive availability, flags and allowedActions through one implementation (INV-26, W2).
import { availability } from '../rules/availability.ts';
import { decisionFlags } from '../rules/decisionFlags.ts';
import { linkFlags } from '../rules/linkFlags.ts';
import { allowedActions } from '../rules/sm/allowedActions.ts';
import type { RuleFns } from '../store/itemState.ts';

export const RULES: RuleFns = { availability, decisionFlags, linkFlags, allowedActions };
