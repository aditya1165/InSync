// The six state machines and the pure allowedActions() (C10).
export { SM1, SM1_EVENTS, SM1_GUARDS, type Sm1Event, type Sm1Guard } from './sm1-decision.ts';
export { SM2, SM2_EVENTS, SM2_GUARDS, type Sm2Event, type Sm2Guard } from './sm2-link.ts';
export { SM3, SM3_EVENTS, type Sm3Event } from './sm3-assessment.ts';
export { SM4, SM4_EVENTS, type Sm4Event } from './sm4-review-item.ts';
export { SM5, SM5_EVENTS, type Sm5Event } from './sm5-mapping.ts';
export { SM6, SM6_EVENTS, cursorTarget, type CursorInput, type Sm6Event } from './sm6-session.ts';
export { nextState, type Actor, type StateMachine, type Transition } from './types.ts';
export { allowedActions, type AllowedActionsInput, type UndoInfo } from './allowedActions.ts';
