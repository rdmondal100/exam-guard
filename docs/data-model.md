# Data model

SQLite on the teacher PC only, accessed by the server process (better-sqlite3, `journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`). Migrations are numbered SQL files in `apps/server/src/db/migrations/` (opened and applied by `db/connectDb.ts`; SQL lives in `db/repositories/*.repo.ts`) (`0001_init.sql`, ...), applied in a transaction at startup, with the version kept in `PRAGMA user_version`.

**Conventions**
- IDs: `TEXT` UUIDv7 (time-sortable) unless noted.
- Times: `INTEGER` Unix ms, server clock.
- Marks: `INTEGER` **half-units** (4.5 marks = `9`).
- JSON columns: `TEXT` validated by the matching Zod schema in `packages/shared` on read and write.
- Enums: `TEXT` with a `CHECK` constraint.

## Tables

### settings
| col | type | notes |
|---|---|---|
| key | TEXT PK | one row per section (M43, `TeacherSettingsSchema` in `packages/shared`): `ai` `{provider, model}`, `grading` `{concurrency}`, `defaults` `{durationMin, monitoring}`, `runner.limits` `{timeMs, memoryMb, outputBytes, processes}`, `server` `{studentPort}`, `retention` `{screenshotDays}` (M44, `null` = keep); a missing or invalid row reads as that section's default |
| value | TEXT | JSON |

The AI API key is **not** here. It's stored by Electron main with `safeStorage` in `secrets.bin` (see layout).

### teacher
| col | type | notes |
|---|---|---|
| id | INTEGER PK | always 1 in Stage 1 |
| password_hash | TEXT | scrypt `N=2^15,r=8,p=1`, salt, encoded |
| recovery_questions | TEXT, nullable | M68 (0021): JSON array of the 3 chosen question ids |
| recovery_hash | TEXT, nullable | one scrypt hash over all 3 normalised answers |
| created_at, updated_at | INTEGER | |

### class_lists
| col | type | notes |
|---|---|---|
| id | TEXT PK | |
| name | TEXT NOT NULL | |
| created_at | INTEGER | |

### class_students
| col | type | notes |
|---|---|---|
| id | TEXT PK | |
| class_list_id | TEXT FK → class_lists ON DELETE CASCADE | |
| student_code | TEXT NOT NULL | student ID from CSV, trimmed |
| name | TEXT NOT NULL | |
UNIQUE(class_list_id, student_code)

### exams
| col | type | notes |
|---|---|---|
| id | TEXT PK | |
| title | TEXT NOT NULL | |
| state | TEXT | `draft, ready, hosting, running, ended, grading, in_review, finalized` |
| duration_sec | INTEGER NOT NULL | |
| class_list_id | TEXT FK → class_lists (RESTRICT) | nullable while draft |
| monitoring_json | TEXT | per-exam monitoring settings (screenshot policy, high-severity apps, thresholds) |
| pin | TEXT | 6 digits, set when hosting starts |
| global_extension_sec | INTEGER DEFAULT 0 | "extend all" |
| paused_at | INTEGER | M58 (0018): server time the teacher paused the running exam; NULL when not paused, cleared at the end |
| paused_ms | INTEGER DEFAULT 0 | M58: all finished pauses, ms; every deadline moves by it (the pause still going on counts only in the server's own checks) |
| terminal_enabled | INTEGER DEFAULT 0 | exam terminal switch (M15b, migration 0006); off by default |
| terminal_minutes | INTEGER | "on for N minutes" chosen before Start, cleared when Start sets `terminal_until` |
| terminal_until | INTEGER | server time the terminal turns off by itself; NULL = no end |
| files_enabled | INTEGER DEFAULT 1 | student Files panel switch (M15e, migration 0007); on by default; copied by duplicate |
| hosting_started_at, started_at, ended_at, finalized_at | INTEGER | nullable |
| run_limits_json | TEXT, nullable | M43 (migration 0015): the Settings run limits copied at hosting start (`{timeMs, outputBytes}`; older rows also hold `memoryMb`/`processes`, ignored); NULL = the defaults |
| created_at, updated_at | INTEGER | |
INDEX(state)

### questions
| col | type | notes |
|---|---|---|
| id | TEXT PK | |
| exam_id | TEXT FK → exams ON DELETE CASCADE | |
| position | INTEGER NOT NULL | |
| type | TEXT | `code, written` |
| body | TEXT NOT NULL | Markdown problem statement |
| marks | INTEGER NOT NULL | half-units, = sum of criteria |
| allowed_languages_json | TEXT | e.g. `["c","cpp","js"]`. NULL for written |
| student_note | TEXT | shown to students |
| sample_answer | TEXT NOT NULL | |
| sample_language | TEXT | `c, cpp, js, text, ...` |
| ai_notes | TEXT | |
UNIQUE(exam_id, position)

### marking_criteria
| col | type | notes |
|---|---|---|
| id | TEXT PK | |
| question_id | TEXT FK → questions ON DELETE CASCADE | |
| position | INTEGER | |
| name | TEXT NOT NULL | |
| max_marks | INTEGER NOT NULL | half-units |
UNIQUE(question_id, name)

### exam_students (one row per student per exam; this is the "session")
| col | type | notes |
|---|---|---|
| id | TEXT PK | |
| exam_id | TEXT FK → exams ON DELETE CASCADE | |
| class_student_id | TEXT FK → class_students | |
| anon_id | TEXT NOT NULL | random, sent to the AI instead of identity |
| state | TEXT | `not_joined, lobby, active, locked, submitted, ended_by_teacher` |
| connected | INTEGER (0/1) | live flag, tracked separately from state |
| token_hash | TEXT | SHA-256 of the session token. NULL = no active session |
| device_id | TEXT | bound on first join. Cleared by teacher reset |
| pinned_fp | TEXT | cert fingerprint the student trusted |
| lock_reason | TEXT, nullable | `teacher` (M35) while `locked` (migration 0012; the old `agent` value is turned into `teacher` by 0016) |
| extension_sec | INTEGER DEFAULT 0 | |
| joined_at, started_at, submitted_at, last_seen_at | INTEGER | |
| submission_hash | TEXT | the receipt hash (M18): SHA-256 of the canonical JSON of `[{questionId, language, sha256}]` sorted by `questionId` (see `final_answers`); set with `submitted_at` when the answers become final, also for `ended_by_teacher` |
| risk_score | INTEGER DEFAULT 0 | denormalised: the sum of the risk points of the student's events, added as each one is stored (M31, protocol §3) |
| outside_ms_total | INTEGER DEFAULT 0 | denormalised |
UNIQUE(exam_id, class_student_id); UNIQUE(token_hash); INDEX(exam_id, state); INDEX(exam_id, risk_score DESC)

### exam_files (files the teacher attaches to an exam, M15f, migration 0008)
| column | type | notes |
|---|---|---|
| id | TEXT PK | UUIDv7; also the file name on disk |
| exam_id | TEXT FK → exams (CASCADE) | |
| name | TEXT NOT NULL COLLATE NOCASE | what the student's copy is called; unique per exam in any letter case |
| size | INTEGER | bytes |
| sha256 | TEXT | hex; students verify it after the download |
| created_at | INTEGER | list order |
UNIQUE(exam_id, name). The bytes are in `exam-files/<examId>/<id>` (see the folder layout); a replace gets a new id.

### answer_versions (every autosave, M16, migration 0009)
| col | type | notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| exam_student_id | TEXT FK → exam_students ON DELETE CASCADE | |
| question_id | TEXT FK → questions | |
| language | TEXT | `text` for written |
| content | TEXT | |
| selected | INTEGER (0/1) | this language was the selected one when saved |
| reason | TEXT | `interval, run, switch_question, switch_language, submit, final` |
| flags | TEXT | the student's own compiler / Node flags for this buffer; NULL for written answers |
| client_seq | INTEGER | |
| client_ts, server_ts | INTEGER | |
UNIQUE(exam_student_id, client_seq); INDEX(exam_student_id, question_id, language, id DESC)

### final_answers (written at submit, auto-submit or the teacher's End; immutable; M18, migration 0010)
One row per question of the exam for every finalized student, in one transaction with the `exam_students` change. A question the student never answered gets an empty `content` and its first allowed language (or `text`). `language` is the language of the newest version saved as selected, else the newest version's language.
| col | type | notes |
|---|---|---|
| exam_student_id | TEXT FK | PK part |
| question_id | TEXT FK | PK part |
| language | TEXT | the selected language at submit |
| content | TEXT | empty string if never answered |
| version_id | INTEGER FK → answer_versions | nullable |
| sha256 | TEXT | hex SHA-256 of `content` (UTF-8) |
| submitted_at | INTEGER | |
PRIMARY KEY(exam_student_id, question_id)

### events
| col | type | notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| exam_id | TEXT FK | |
| exam_student_id | TEXT FK, nullable | null = exam-level |
| type | TEXT | e.g. `focus_lost, focus_returned, title_changed, still_outside, app_launched, processes_at_start, monitor_changed, secure_desktop, taskmgr_opened, paste_blocked, large_insertion, run_executed, duplicate_login, network_lost, network_restored, terminal_opened, terminal_closed, terminal_command, package_installed` (the terminal types since M15b). Older exams may also hold `agent_lost`, `app_relaunched` and `internet_*` from the removed agent |
| severity | TEXT | `low, medium, high, critical` (set by the server classifier) |
| server_ts | INTEGER | |
| client_ts | INTEGER | when it happened on the student PC |
| details_json | TEXT | exe, path, pid, window title, `domain` + `url` (or `privateWindow`) for a browser, durationMs, ... (`EvidenceDetails`) |
| screenshot_path | TEXT | relative to the data folder, nullable |
| source | TEXT | `monitor, app, server` (migration 0016 rebuilt the table: the old `agent` rows are `monitor`) |
| dedupe_key | TEXT | `monitor:<examStudentId>:<runId>:<n>` or `app:<id>`, makes replays idempotent |
UNIQUE(dedupe_key); INDEX(exam_id, server_ts); INDEX(exam_student_id, server_ts); INDEX(exam_id, severity, server_ts)

### teacher_actions (audit log)
| col | type | notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| exam_id | TEXT FK | |
| exam_student_id | TEXT FK, nullable | null = global action |
| action | TEXT | `message, warn, lock, unlock, extend, end, reset_session, broadcast, extend_all, end_all, start, host, stop_hosting, terminal, grade_edit, finalize, ...`. `terminal` (M15b): payload `{enabled, minutes?}`, or `{enabled:false, reason:"time_up"}` when the window ran out (written by the server). M36: `extend_all {minutes}`, `broadcast {kind, text, sent}`, `end_all {reason: manual|time_up}` (time_up is written by the server), `host`, `start`, `stop_hosting` `{}`; read by `GET /exams/:id/actions` |
| payload_json | TEXT | |
| ts | INTEGER | |
INDEX(exam_id, ts)

### terminal_chunks (exam terminal transcripts, M15b)
| col | type | notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | arrival order = transcript order |
| exam_student_id | TEXT FK → exam_students ON DELETE CASCADE | |
| chunk_key | TEXT | `<examStudentId>:<client key>`, or `truncated:<examStudentId>` for the one cap marker |
| server_ts, client_ts | INTEGER | |
| text | TEXT | terminal output as shown to the student (ANSI kept), ≤16 KB per row |
UNIQUE(chunk_key); INDEX(exam_student_id, id). At most 1 MB of text per student; later chunks are dropped after one marker.

### grading_jobs (M38, migration 0013)
| col | type | notes |
|---|---|---|
| id | TEXT PK | |
| exam_id | TEXT FK | |
| question_id | TEXT FK | |
| kind | TEXT | `initial, reevaluate` |
| instruction | TEXT | for re-evaluation |
| scope_json | TEXT | which exam_student_ids |
| state | TEXT | `queued, running, done, failed, cancelled` |
| total, done_count, failed_count | INTEGER | answers in scope, graded, given up on |
| error | TEXT | why a failed job stopped (e.g. the key was refused) |
| position | INTEGER | the question's position when the run started |
| provider, model, prompt_version | TEXT | |
| created_at, finished_at | INTEGER | |
INDEX(exam_id, state)

### evaluations (append-only history: every AI result and every teacher edit)
| col | type | notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| exam_student_id | TEXT FK | |
| question_id | TEXT FK | |
| job_id | TEXT FK → grading_jobs, nullable | null for teacher edits |
| author | TEXT | `ai, teacher` |
| status | TEXT | `ok, invalid, error` |
| criteria_json | TEXT | `[{name,max,awarded,reason}]`, half-units |
| total | INTEGER | half-units; NULL unless `status = ok` |
| feedback | TEXT | |
| teacher_notes_json | TEXT | `[{line,issue}]` |
| confidence | TEXT | `high, medium, low`, null for teacher |
| provider, model, prompt_version | TEXT | AI only |
| instruction | TEXT | re-evaluation instruction, if any |
| raw_response | TEXT | AI only: the reply, or `<kind>: <message>` for a failed call |
| problems_json | TEXT | why an `invalid` reply was refused (the repair hint) |
| attempt | INTEGER | |
| created_at | INTEGER | |
INDEX(exam_student_id, question_id, id DESC); INDEX(job_id)

### answer_grades (current grade per answer; points into history)
| col | type | notes |
|---|---|---|
| exam_student_id, question_id | TEXT | composite PK, FK → final_answers |
| status | TEXT | `pending, ai_graded, verified, modified, needs_manual` |
| current_evaluation_id | INTEGER FK → evaluations, nullable | NULL while pending and for `needs_manual` |
| total | INTEGER | half-units, denormalised, nullable |
| confidence | TEXT | denormalised from the current evaluation (low-confidence counts) |
| queued_job_id | TEXT FK → grading_jobs ON DELETE SET NULL, nullable | M41 (migration 0014): the `reevaluate` job that still has to grade this answer. The grade stays as it is until then; cleared when a new grade is set, and for jobs that stop (cancelled, failed) |
| updated_at | INTEGER | |
INDEX(question_id, status); INDEX(queued_job_id)

## Relationships (summary)
`class_lists 1─* class_students`, `exams 1─* questions 1─* marking_criteria`, `exams 1─* exam_students *─1 class_students`, `exam_students 1─* answer_versions`, `exam_students 1─* final_answers 1─1 answer_grades`, `exam_students 1─* terminal_chunks`, `answer_grades → evaluations (current)`, `exams 1─* events / teacher_actions / grading_jobs`.

Deleting an exam cascades to everything under it and deletes its screenshot folder and its `exam-files/<examId>/` folder (`exams 1─* exam_files`). Class lists that are assigned to an exam can't be deleted.

## Data folder layout (teacher PC)
Default `%APPDATA%\ExamGuard\` (Electron userData, per profile in dev). Movable in Settings (M44): `<userData>\dataLocation.json` `{dataDir}` then points at the new folder; only the entries below move (Electron's own files and `theme.json` stay in userData). `exams.practice` (0017, M53): a practice exam records no events and is never graded.
```
db/examguard.sqlite (+ -wal, -shm)
secrets.bin                      safeStorage-encrypted: AI API key
certs/server.key, server.crt     self-signed TLS (key never leaves the PC)
screenshots/<examId>/<examStudentId>/<eventId>.jpg
exam-files/<examId>/<fileId>     the files the teacher attached to the exam (M15f)
exports/<examTitle>_<yyyyMMdd-HHmm>.csv   results (M42): UTF-8 with BOM, CRLF; Windows-illegal title characters become `_`
backups/<yyyyMMdd-HHmmss>/       examguard.sqlite (online backup) + copy of screenshots/ (`-2`, `-3` … within one second)
logs/main.log, server.log        rotated, 5 × 5 MB
```
- Backups use the better-sqlite3 `backup()` API (safe while running). Built (M42): before finalize (`services/results/backup.ts`); planned: at exam end and manually from Settings (M43).
- Retention (built M44): `retention.screenshotDays` (default `null`: keep until the exam is deleted) deletes the screenshot files of exams that are not hosting or running and nulls `screenshot_path`, at each server start and when saved.

## Student PC local storage
```
%APPDATA%\ExamGuard Student\           (Electron userData, student user; M52)
  queue/<examStudentId>.jsonl          pending `answer.save` / `event` (monitor evidence too, without its picture) / `transcript` frames the server has not acked (M17). One safeStorage-encrypted line per frame, plus a plain `-<key>` line when it is acked; the file is deleted when empty and compacted when acked lines pile up. Named after the student row because main does not know the exam id; a re-join finds the same file
  session/session.enc                  encrypted (safeStorage): token, server address and port, pinned fingerprint, examStudentId, name, exam title (M17). Written when the student accepts the notice; removed on `unauthorized`, when the exam ends and on Leave. The editors' content is not stored here: it comes from the server (`GET /answers/latest`) plus the queue
%LOCALAPPDATA%\ExamGuard\run\<examStudentId>\
  <questionId>\<lang>\                 code-run folder (wiped per run and at exam end)
  workspace\                           project folder: cwd of the terminal and of Run, the Files panel's root; node_modules, site-packages, .msys\ (pacman root); kept between runs
  .examguard\                          bin\ shims, pacman.conf, gnupg\ keyring copy (ExamGuard's, not the student's)
  .examguard\exam-files\               the teacher's files while they wait for the exam to start: <fileId>, revealed.json (ids already copied into workspace\)
```
