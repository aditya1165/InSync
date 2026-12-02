-- Digest of the assessment inputs that can change while a pull request is idle.
ALTER TABLE assessment ADD COLUMN input_signature TEXT;
