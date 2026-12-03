-- The teacher's fullscreen switch (M67): 0 lets the student exam window be a normal, minimizable window.
ALTER TABLE exams ADD COLUMN fullscreen INTEGER NOT NULL DEFAULT 1
  CHECK (fullscreen IN (0, 1));
