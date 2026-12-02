// The rules/ functions commands use for eligibility, handed to store/itemState so commands and item DTOs
// derive availability, flags and allowedActions through one implementation (INV-26, W2).
import { availability } from '../rules/availability.ts';
import { decisionFlags } from '../rules/decisionFlags.ts';
import { linkFlags } from '../rules/linkFlags.ts';
import { allowedActions } from '../rules/sm/allowedActions.ts';
import type { RuleFns } from '../store/itemState.ts';

export const RULES: RuleFns = { availability, decisionFlags, linkFlags, allowedActions };
