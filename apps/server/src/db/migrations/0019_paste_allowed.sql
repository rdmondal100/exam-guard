-- The teacher's copy-paste switch: 1 lets students paste text copied outside the exam.
ALTER TABLE exams ADD COLUMN paste_allowed INTEGER NOT NULL DEFAULT 0
  CHECK (paste_allowed IN (0, 1));
