-- An evidence refresh can observe a newer PR head without publishing a judgment or an assessment.
ALTER TABLE source_observation ADD COLUMN pr_head_sha TEXT;
