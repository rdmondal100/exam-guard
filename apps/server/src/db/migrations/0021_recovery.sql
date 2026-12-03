-- M68: password recovery questions. The answers are only kept as one scrypt hash.
ALTER TABLE teacher ADD COLUMN recovery_questions TEXT;
ALTER TABLE teacher ADD COLUMN recovery_hash TEXT;
