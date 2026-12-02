-- 002: CCR-3 (accepted at the WP4 review). judge_link's agreement isn't part of the pair-wide signals,
-- so "E with S = unrelated" (High with "signals disagree", design §6 V12) couldn't be derived from
-- pr_link. The flag of the shared score is stored with it; the AI's latest judgment of a decided pair
-- keeps its own copy beside the other ai_* columns (W-3).
ALTER TABLE pr_link ADD COLUMN signals_disagree INTEGER NOT NULL DEFAULT 0 CHECK (signals_disagree IN (0, 1));
ALTER TABLE pr_link ADD COLUMN ai_signals_disagree INTEGER NOT NULL DEFAULT 0 CHECK (ai_signals_disagree IN (0, 1));
