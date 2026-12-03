# Milestones

Build order for Stage 1, organised by the phases in `requirements.md` §10. Each milestone fits one focused session. **[D]** = deferrable to Stage 2 if time runs short (decided at the checkpoint after Phase 4). **SPIKE** = proof of concept; keep the code if it's usable, otherwise record what you learned in `decisions.md`.

Manual tests use the dev PC (teacher + student profiles, see CLAUDE.md "Dev safety") and the **second laptop** on the same LAN. Design details are in `architecture.md`, `protocol.md` and `data-model.md`. Milestones only reference them.

---

## Phase 1 — Foundation
*Done when: teacher app starts, server runs, database created, both modes open.*

### M01 Monorepo skeleton
- **Goal:** pnpm workspace + Cargo workspace build and test, with nothing app-specific yet.
- **Touches:** root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json` (strict), ESLint (`no-explicit-any` = error), Prettier, Vitest config, `Cargo.toml` workspace with empty `agent/eg-agent` and `agent/eg-runner` crates, `packages/shared` with `PROTOCOL_VERSION` + one sample Zod schema + test, `.gitignore`, CLAUDE.md commands updated.
- **Accept:** `pnpm install`, `pnpm build`, `pnpm test`, `pnpm lint` and `cargo build` all pass. A file with `any` fails lint.
- **Manual test:** run the commands above. Add `const x: any = 1` and see lint fail.

### M02 Electron shell + mode selection
- **Goal:** the desktop app opens a secure window and the first-launch screen picks Teacher or Student.
- **Touches:** `apps/desktop` (electron-vite, React, Tailwind, shadcn init), `main/window/mainWindow.ts` (contextIsolation, sandbox, no nodeIntegration, DevTools off when packaged, CSP), `preload/` typed bridge, `main/mode/installType.ts` (reads `HKLM\Software\ExamGuard\InstallType`; `student` hides Teacher mode), `--profile` flag → separate userData, `pnpm dev:teacher` / `dev:student`.
- **Accept:** the mode is remembered per profile. Two profiles run at once. The renderer has no `require`/`process`.
- **Manual test:** start both dev scripts, pick a mode in each, restart, and the modes are remembered. In the dev console, `typeof require` is `undefined`.

### M03 Exam server in a utilityProcess
- **Goal:** Teacher mode starts `apps/server` as a utilityProcess and restarts it on crash.
- **Touches:** `apps/server/src/server.ts`, `app.ts` (loopback 47821, `/api/v1/health`, token check), `apps/desktop/main/server/serverHost.ts` (spawn, backoff restart, MessagePort, token handoff to preload), logs.
- **Accept:** health returns 200 with the token and 401 without it. Killing the server process makes it restart and the UI banner shows "server restarted".
- **Manual test:** Teacher mode → status chip "Server running". End the utility process in Task Manager → it comes back within about 2 s.

### M04 SQLite + migrations
- **Goal:** the database is created in the data folder with the migration runner and the first tables.
- **Touches:** `apps/server/src/db/{connectDb,migrate}.ts`, `migrations/0001_init.sql` (settings, teacher; other tables come with their features), repo helpers, tests with a temp DB.
- **Accept:** a fresh profile creates `db/examguard.sqlite` in WAL mode with `user_version=1`. Re-running is a no-op. Tests pass.
- **Manual test:** delete the profile folder, start the app, and check the file exists (open it in DB Browser for SQLite).

### M05 Teacher password and login gate — **Phase 1 demo**
- **Goal:** first run sets the teacher password, and every later run asks for it before showing anything.
- **Touches:** `apps/server/src/services/auth/` + `utils/passwordHash.ts` (scrypt), `/auth/setup|login`, teacher renderer routes: setup, login, empty home shell with nav.
- **Accept:** the wrong password is rejected (with a rate limit). Teacher pages can't be reached without logging in. Student mode is unaffected.
- **Manual test (demo):** fresh profile → set password → restart → log in → home shown, server running, DB created. The student profile opens Student mode.

---

## Phase 2 — Exam setup & joining
*Done when: a student on another PC joins an exam and waits in the lobby.*

### M06 Class list CSV import
- **Goal:** import a class list from CSV with a preview and error report.
- **Touches:** migration (class_lists, class_students), papaparse import service, endpoints, Class Lists page (TanStack Table).
- **Accept:** handles BOM, quotes, Excel CSV, duplicate and blank IDs (reported, not imported). A list in use can't be deleted.
- **Manual test:** import a 200-row CSV with 3 bad rows → preview shows 3 errors, and 197 rows are saved.

### M07 Exam CRUD and settings
- **Goal:** create, edit, duplicate and delete exams with duration, monitoring settings and an assigned class list.
- **Touches:** migration (exams), exam service + state machine module (`exam-state.ts` with allowed transitions + tests), Exams list and Exam settings pages.
- **Accept:** duplicate copies settings and questions (once M08 lands) but no runtime data. Invalid state transitions are rejected.
- **Manual test:** create, duplicate, rename and delete exams. Duration and class list persist after restart.

### M08 Question editor
- **Goal:** code and written questions with a marking guide, allowed languages, a note to students, a sample answer and AI notes. Reorderable.
- **Touches:** migration (questions, marking_criteria), shared schemas, question editor UI (Monaco for the sample answer), half-mark input, `POST /exams/:id/ready` validation.
- **Accept:** marks = sum of criteria. Ready fails with clear reasons (no questions, no class list, missing sample answer or criteria). Reorder persists.
- **Manual test:** build a 3-question exam (2 code, 1 written) and mark it Ready. Remove a criterion and Ready is refused.

### M09 Hosting: TLS, PIN, student listener
- **Goal:** "Start hosting" opens the student HTTPS/WSS listener with a self-signed cert and shows the hosting screen.
- **Touches:** `server/utils/tls/cert.ts` (selfsigned, stored in `certs/`, fingerprint + 4-char code), `studentApp.ts` (0.0.0.0:47820, only while hosting), `/info`, PIN generation, hosting screen (PIN, LAN addresses, port, fp code, join counts), power-save blocker in main.
- **Accept:** `curl -k https://<ip>:47820/api/v1/info` works while hosting and is refused after stopping. Sleep is blocked while hosting.
- **Manual test:** start hosting and run the curl from the laptop. `powercfg /requests` on the teacher PC lists ExamGuard.

### M10 Discovery + manual IP + cert pinning
- **Goal:** the student app finds hosting teachers over mDNS or by manual IP, and pins the cert.
- **Touches:** server mDNS advertiser (bonjour-service, TXT v/exam/fp), student main `discovery.ts` + `tlsPin.ts` (custom `checkServerIdentity` / Electron `setCertificateVerifyProc` limited to the pinned fp), student "Find exam" screen with the fp code shown for manual IP.
- **Accept:** the laptop discovers the teacher on the LAN. Manual IP works. A mismatched cert (regenerated mid-session) is refused with a clear message.
- **Manual test:** on the laptop, the exam appears in the list. Enter the IP manually and compare the 4-char code with the teacher screen.

### M11 Student join + monitoring notice
- **Goal:** join with student ID + PIN, confirm the name, accept the monitoring notice, one session per student.
- **Touches:** migration (exam_students, events, teacher_actions), `/join`, `/join/confirm`, token issue/hash, deviceId (MachineGuid hash, read in student main), duplicate-login rejection + `duplicate_login` event, rate limit, student join + notice screens. Agent check stubbed (`agent: {ok:true}` in dev) and enforced in M21.
- **Accept:** a wrong PIN or someone not on the list is rejected. The same ID from a different device is rejected and logged. The same device re-joins (resume).
- **Manual test:** join from the laptop, then try the same ID from the dev-PC student profile → rejected, and an event row exists.

### M12 WebSocket session, lobby, student-sim v1 — **Phase 2 demo**
- **Goal:** the student's WS connects to the lobby. The teacher sees a live roster and join counts.
- **Touches:** `server/sockets/student.socket.ts` (hello/welcome, ping/pong clock, protocol check, connected flag), teacher WS `subscribe` + `roster`/`hosting` messages, student lobby screen, `tools/student-sim` v1 (N students: join → lobby, CLI flags `--host --pin --students --csv`).
- **Accept:** roster updates within 1 s. Disconnecting shows the student as disconnected. The sim with 200 students holds the lobby stable.
- **Manual test (demo):** the laptop student joins and waits in the lobby, and the teacher sees them. Then `pnpm sim -- --students 200` → hosting counts show 201.

---

## Phase 3 — Taking the exam
*Done when: a student completes and submits a full exam, surviving a network drop.*

### M13 Start + exam client shell
- **Goal:** the teacher clicks Start. Students get questions, the server-authoritative timer, and a fullscreen window that can't be closed.
- **Touches:** `/start`, deadline computation module + tests (late join = same end), `state` push, student exam window (fullscreen, not always-on-top, close/quit prevented while active), question list/navigation, written answer box, timer, connection indicator, "monitoring active" badge (static for now).
- **Accept:** late joiners see the same deadline. Alt+F4 and the close button do nothing during the exam. The timer stays within ±1 s of the server.
- **Manual test:** start with the laptop in the lobby, try Alt+F4, join late from the sim, and compare the timers.

### M14 Monaco + per-language code buffers
- **Goal:** code questions use Monaco with a language dropdown (allowed languages only) and a buffer per language.
- **Touches:** student renderer editor components, local Monaco workers (no CDN), Zustand store `answers[questionId][language]`, "will submit: C++" indicator, note to students display.
- **Accept:** switching C++ → JS → C++ restores the C++ code. Only the allowed languages are listed.
- **Manual test:** write code in two languages, switch back and forth, and change questions.

### M15 Local code runner (C, C++, JS)
- **Goal:** Run/Stop with stdin, Output/Errors tabs, exit code, run time and limits.
- **Touches:** `agent/eg-runner` (Job Object launcher + tests), `scripts/fetch-toolchains` (WinLibs MinGW → `resources/toolchains`), `apps/desktop/main/runner/{languages,run,parse-gcc}.ts`, run panel UI, Monaco markers from gcc, cooldown, `run_executed` event.
- **Accept:** an infinite loop is stopped at 5 s, a 1 GB allocation at 256 MB, and output is capped at 64 KB, each with a clear message. A compile error underlines the line. Fork bombs are contained (process limit).
- **Manual test:** run hello world in C, C++ and JS, then try `while(1);`, a big malloc, printing in a loop, and a syntax error.

### M15a SPIKE — Exam terminal (node-pty + xterm.js)
- **Goal:** prove a real terminal works in the student window and that packages install without admin rights.
- **Touches:** node-pty (ConPTY) in student main (native module under Electron 44: prebuilt or rebuild), xterm.js tab under the editor, IPC stream main ↔ renderer (no Node in renderer), workspace `%LOCALAPPDATA%\ExamGuard\run\<examStudentId>\workspace`, PATH with the bundled tools, the terminal's processes in a Job Object (killed on close), MSYS2 `pacman` alongside WinLibs (or MSYS2's own UCRT gcc instead, decided here), bundled `npm` with a `node` shim (`node.cmd` → ExamGuard.exe as Node), **MinGW trimmed to C/C++** in `fetch-toolchains` (drop Fortran/Objective-C/Ada/docs; keep gcc, g++, binutils) with the size recorded.
- **Accept:** in a dev run, `npm i lodash` and `pacman -S mingw-w64-ucrt-x86_64-freeglut` work as a standard user; a GLUT program builds from the terminal; closing the terminal kills a running `ping -t`. Result and the toolchain choice are in decisions.md (M15a).
- **Manual test:** open the terminal in an exam, install one npm package and one pacman library, build and run a small program, close the terminal.

### M15b Teacher terminal toggle + command logging
- **Goal:** the teacher turns the exam terminal on/off (optionally "for N minutes"); every command is logged.
- **Touches:** shared `state.terminal` (`{enabled, until}`), `POST /exams/:id/actions {type:'terminal', enabled, minutes?}` + `teacher_actions`, server timer for the window (server time), dashboard toggle with countdown, student main enforces it, `terminal_opened|terminal_closed|terminal_command|package_installed` events, transcript storage + teacher view.
- **Accept:** turning it off mid-command closes the terminal and kills its processes within 1 s; the "N minutes" window closes on time; late joiners get the current state; every command line appears as an event.
- **Manual test:** turn on for 2 minutes from the teacher, run commands on the laptop, watch the events and the auto-off.

### M15c Workspace runs, own flags, one console for every run
- **Goal:** Run builds against what the student installed, accepts their flags, can run window programs, and supports step-by-step input, all in one console with no mode to choose.
- **Touches:** runner config: workspace include/lib paths, `node_modules`, extra flags per answer (stored with the answer, shown in the run panel), the program always runs in a pseudo-console (xterm.js) with typed input; window programs open their own window; wall time 10 min with Stop (replaces the 5 s of M15); `run_executed` details include flags.
- **Accept:** an OpenGL/GLUT window program and a graphics.h program run from Run; an interactive `scanf` loop works in the console; memory, process and output limits are the M15 ones, and the wall time is 10 min.
- **Manual test:** install freeglut (M15a), run a spinning-cube program and Stop it; run a menu-driven C program and type into it.

### M15d Python runtime + pip
- **Goal:** Python 3 as an allowed language with `pip` installs into the workspace.
- **Touches:** a Python 3 build **with tkinter** (python-build-standalone `install_only` 3.13, not the embeddable zip) fetched by `fetch-toolchains`, `QUESTION_LANGUAGES` (`py`) + runner config + Monaco, workspace `site-packages` (`PIP_TARGET` and `PYTHONPATH`), `python`/`pip` shims in the terminal, question editor checkbox (it lists `QUESTION_LANGUAGES`).
- **Accept:** `pip install numpy` in the terminal, then a NumPy program runs from Run; a matplotlib window opens from Run; Python runs meet the limits.
- **Manual test:** a Python question with numpy and a matplotlib plot.

### M15e Project folder for Run + Files panel
- **Goal:** programs can read and write files (`open('data.txt')`, `fopen`, `savefig`), the files stay between runs, and the student can create, edit and look at them without the terminal.
- **Touches:** Run's cwd is the exam `workspace` (the terminal's folder), not the wiped per-question run folder, which keeps only the source, the build output and helper files; the workspace is also on `PYTHONPATH`, `NODE_PATH` and the C/C++ include path. A light Files panel in the student exam screen (list, new file/folder, rename, delete, text editor, in-app image preview) over `files:*` IPC with a path-escape guard and size limits. Teacher switch per exam (`exams.files_enabled`, migration 0007, default on). Files stay on the student PC: not submitted, not graded.
- **Accept:** a Python or C program reads a file made in the Files panel; a file the program writes shows in the panel after the run and is still there after the next run; a `savefig` PNG previews in the panel; the terminal's `dir` shows the same files; a path that climbs out of the folder (`..`, a drive letter, a junction) is refused; with Files off the button is gone and the IPC refuses.
- **Manual test:** `pnpm dev:teacher` and `pnpm dev:student`, `cargo build -p eg-runner` first. (1) Files → New file `data.txt`, type text, run `print(open('data.txt').read())`. (2) Run `open('out.txt','w').write('hi')` twice; `out.txt` shows in the panel after Refresh or the run. (3) With matplotlib installed, `plt.savefig('a.png')`; click `a.png` to preview. (4) In the terminal, `dir` shows the same files; `fopen("data.txt","r")` works in C. (5) Try the names `..\x`, `con` and `a:b`; each is refused. (6) Turn Files off in the exam settings (draft or ready exam) and host a new run: the Files button is gone.

### M15f Teacher-provided exam files
- **Goal:** the teacher attaches the files a question needs (a data file, a picture a program loads) to the exam once, and every student gets them in their project folder without doing anything.
- **Touches:** migration 0008 `exam_files` + bytes on disk (`<dataDir>/exam-files/<examId>/<fileId>`); teacher routes `GET/POST/DELETE /exams/:id/files` (raw upload, replace by name, draft/ready only, 25 MB per file, 50 MB and 50 files per exam); duplicate copies the files and deleting an exam removes them; `SessionState.examFiles` (the manifest: id, name, size, SHA-256); student route `GET /api/v1/exam-files/:fileId` (session token, own exam, hosting or running, Files switch on); a shared file-name rule (`checkFileName`); student main `ExamFileSync` + streaming `downloadExamFile` over the pinned connection: files download into a hidden staging folder in the lobby and are copied into the project folder when the exam runs; "Exam files" section in the teacher's exam page; progress and Try again in the lobby and the exam screen.
- **Accept:** a file attached to a draft exam is in every joined student's project folder right after Start; the lobby shows the download finish; a file the student deleted does not come back after a reconnect or restart; a wrong checksum, wrong size or a name that is not allowed is never written; with the Files switch off, nothing is sent; after hosting begins the teacher cannot change the files.
- **Manual test:** `pnpm dev:teacher` and `pnpm dev:student`. (1) Attach `data.csv` and `logo.png` to a draft exam, mark it ready, host. (2) Join as a student: the lobby says "Your exam files are ready (2)". (3) Start: both files are in the Files panel, and a Python program reads `data.csv`. (4) Delete `data.csv`, close and reopen the student app, rejoin: it is not back. (5) Try a file over 25 MB, a name with `:` and a second file with the same name in other letter case (it replaces). (6) Duplicate the exam: the files are copied. (7) Once hosting, Add files is disabled and the route answers 409.

### M16 Autosave + versions
- **Goal:** answers autosave to the server as versions.
- **Touches:** migration (answer_versions), `answer.save`/`answer.ack` (no `answer.select`: a language switch is a save with `switch_language`), batched writer (250 ms/200 rows), student autosave scheduler (10 s on change + Run/switch/submit triggers).
- **Accept:** saves are idempotent on clientSeq. Versions are stored per language. 200 sim students saving every 10 s → server CPU stays low and nothing is lost.
- **Manual test:** type, wait 10 s, and check the version rows. Switch language → a `switch_language` version is saved.

### M17 Offline queue, reconnect, same-PC resume
- **Goal:** no work lost when the network drops or the app or PC restarts.
- **Touches:** student `queue/` (encrypted JSONL), reconnect with backoff, `hello.resume`, session file, restore of buffers and the selected language, server-side `network_lost/restored` events.
- **Accept:** unplugging the laptop's network for 60 s while typing, then reconnecting → every edit arrives. Killing the student app and relaunching → resumes into the exam on the same PC.
- **Manual test:** do exactly the above on the laptop, then compare the final version with what was on screen.
- **Built (2026-10-23):** `main/resume/` (`offline-queue`, `session-store`, `secret-box`, `restore-merge`, `restore-answers`, `resume-ipc`), `GET /answers/latest`, `ConnectionEvents` (server `network_lost` / `network_restored`), a socket watchdog, `StudentFlow` resume step, `RestoringScreen`, Leave button in the lobby. `hello.resume.lastServerSeq` stays 0 (no `serverSeq` commands yet). Decisions are in decisions.md (M17).

### M18 Submit, auto-submit, receipt, student-sim v2 — **Phase 3 demo**
- **Goal:** final submission with a hash + receipt, auto-submit at the deadline with grace.
- **Touches:** migration (final_answers), submit flow + confirmation dialog, deadline scheduler (survives restart), grace handling, receipt screen, sim v2 (answers, autosaves, random disconnects, submit).
- **Accept:** submitted answers can't be changed (server rejects later saves). At time-up, everyone not submitted is auto-submitted with their selected language. Queued pre-deadline saves within 60 s are included.
- **Manual test (demo):** the laptop student does a full exam, pull the cable mid-way, reconnect, submit → receipt hash matches the DB. Run a 2-minute exam with 200 sim students to test auto-submit.

---

### M19 SPIKE — Agent service + helper sees the desktop
- **Goal:** prove that a service-launched SYSTEM helper in the user session can hook foreground changes and capture a non-black screenshot on the target hardware.
- **Touches:** `agent/eg-agent` (minimal: install/uninstall, session-logon launch of the helper, foreground hook log, one BitBlt capture to `%ProgramData%\ExamGuard\spike\`).
- **Accept:** on the laptop, as a standard user, switching windows logs the exe + title, the screenshot shows the real desktop, the student can't kill the helper or stop the service, and it survives logoff/logon. Learnings recorded.
- **Manual test:** install as admin on the laptop, log in as a standard user, switch to Chrome, check the log + JPEG, and try `taskkill` and `sc stop`.

## Phase 4 — Monitoring agent
*Done when: opening Chrome or WhatsApp on a student PC creates a logged event with a screenshot.*

> **Replaced on 2026-11-12 (M50).** The Rust agent of M19–M24 and M26 (service, helper, pipe, evidence buffer, relaunch, tamper lock) and the internet switch of M21a/M21b were removed: the student app monitors by itself (`apps/desktop/src/main/tracking/`) and never changes the PC. The entries below are kept as history; what they built in Rust or on the pipe no longer exists. M25 (paste control) and M27 (large insertion) are in-app and still current.

### M20 Agent service skeleton + helper lifecycle
- **Goal:** a production-shaped service: SCM integration, config, logging, helper launch/restart, `--console` mode.
- **Touches:** `agent/eg-agent/src/{service,helper,session,config,log}.rs`, `scripts/dev-install-agent.ps1` (admin, laptop/dev only) + uninstall.
- **Accept:** killing the helper → restarted within 1 s and logged. `--console` runs both parts without SCM.
- **Manual test:** install on the laptop, kill the helper as admin, and watch it return.

### M21 Pipe link, heartbeat, system check
- **Goal:** the student app and agent talk over the verified named pipe. Join requires a healthy agent.
- **Touches:** `agent/.../pipe.rs` (peer verification), shared pipe schemas, `apps/desktop/main/agent-client.ts` + fake agent (`EG_FAKE_AGENT=1`), system-check screen, `/join` enforcement, `agent.status` WS message.
- **Accept:** join is refused with the agent stopped (admin-stopped) or the helper missing. A fake client process (e.g. PowerShell pipe client) is rejected.
- **Manual test:** on the laptop, stop the service as admin → the join screen shows "Monitoring agent not running". Start it → join works.
- **Built (2026-10-24):** Rust `pipe_frame` / `pipe_msg` / `pipe_conn` / `pipe_security` / `pipe_server` / `system_check` / `helper_link` / `helper_client` / `link`; shared `protocol/agent-pipe.ts`, `agentProblem`, WS `agent.status`; desktop `main/agent/{agent-client,agent-verify,pipe-frames,agent-link,fake-agent,create-agent-link}`; `JoinClient` takes a fresh check; server `JoinService` enforcement and the hub's `agentOk`; the `AgentGate` now blocks only before joining. Decisions are in decisions.md (M21).

### M21a SPIKE — Internet block with WFP (laptop only)
- **Goal:** the agent service blocks outbound internet while keeping the teacher PC reachable, and can never leave the PC offline.
- **Touches:** `agent/eg-agent` WFP code (dynamic session, permit loopback/DHCP/teacher address, block other outbound on all interfaces), lease timer, cleanup on service start/stop, a CLI test switch in `--console` mode.
- **Accept:** with filters on, a browser and `curl https://example.com` fail while the exam (HTTPS/WSS to the teacher) keeps working; killing the service process restores internet at once; the lease restores it after the app goes silent. Run **only on the second laptop** (manual, admin).
- **Manual test:** as above, plus reboot the laptop mid-block → internet is back after boot.
- **Built (2026-10-24):** `eg-agent` `net_rules` / `wfp_filter` / `wfp_engine` / `net_block`; `scripts/dev-net-probe.ps1`. Run on the laptop (checked 2026-10-25). Its `--net-block` console switch was removed in M21b; the same checks run from the teacher dashboard (see decisions.md, M21b).

### M21b Teacher internet toggle
- **Goal:** the teacher turns student internet off/on per exam from the dashboard.
- **Touches:** shared `state.internet`, `POST /exams/:id/actions {type:'internet', enabled}` + `teacher_actions`, pipe `net.set {blocked, allow}` (teacher address from the pinned session), app relays on welcome/state, removal on submit/end/`monitor.stop`, `internet_blocked|internet_allowed` events, dashboard toggle with "applied on N of M PCs".
- **Accept:** toggling off blocks internet on the laptop within 2 s and the event shows; ending the exam or submitting restores it; a late joiner gets the current state; the fake agent (`EG_FAKE_AGENT=1`) acknowledges without touching the network.
- **Manual test:** laptop as student: toggle off → browser fails, exam still works; toggle on → browser works; end exam while off → internet returns.
- **Built (2026-10-24):** migration 0011, `InternetSwitch` + `/actions {type:'internet'}`, `state.internet`, `internet.status` + roster `internetBlocked`, pipe `net.set` / `net.status` (the app repeats `net.set` with each heartbeat as the lease), Rust `NetControl`, student `InternetController`, dashboard `InternetControl` with "applied on N of M PCs", the student "Internet off" chip, the three events. The real-filter run on the laptop was checked 2026-10-25; decisions are in decisions.md (M21b).

### M22 Focus tracking, outside time, screenshots → events
- **Goal:** switches away from ExamGuard produce events with screenshots following the policy (switch, title change, every 20 s, ≥5 s gap).
- **Touches:** helper `focus.rs`, `capture.rs`, `policy.rs`, `exam.window` handling, evidence forwarding app → server, binary screenshot upload, server event store + screenshot files (severity from a simple placeholder rule until M31), minimal teacher "Events" list with a screenshot viewer.
- **Accept:** a switch to Chrome → `focus_lost` with exe/title + screenshot. Switching tabs → a title-change shot. Returning → `focus_returned` with duration. Outside totals add up.
- **Manual test:** on the laptop, open Chrome to a site for 45 s → about 4 screenshots, and the teacher list shows them.
- **Built (2026-10-26):** Rust `policy` / `focus` / `process_tree` / `evidence_queue` (+ `helper_client`, `helper_link`, `pipe_server`, `link` carrying `monitor.start/stop`, `exam.window`, `evidence`, `evidence.ack`); shared `MonitorPolicy`, evidence pipe messages, `AGENT_EVENT_TYPES`, binary screenshot frames, `EventRow`, `SessionState.monitoringPolicy`; desktop `MonitorController`, `AgentLink.setMonitoring/setExamWindow/onEvidence/ackEvidence`, `SessionClient.sendEvidence`; server `EvidenceIntake`, `ScreenshotStore`, `ChunkAssembler`, placeholder severity, `GET /exams/:id/events` and `/screenshots/:eventId`; teacher `EventsPanel` + `ScreenshotDialog`, roster "Outside" time. Decisions in decisions.md (M22).

### M23 App launches + processes at start
- **Goal:** every new user process is reported, and the process list is captured at exam start.
- **Touches:** service `procwatch.rs`, `processes_at_start` evidence, teacher events list shows them.
- **Accept:** launching Notepad (even without focus) logs `app_launched`. The start snapshot lists the running apps.
- **Manual test:** start the exam with Spotify/Discord open, then launch Notepad mid-exam.
- **Built (2026-10-26):** Rust `proc_snapshot` (ToolHelp list, session and token-owner check) and `procwatch` (pure `Tracker` + polling thread, started and stopped by `monitor.start/stop` in `link.rs`); `EvidenceData` gets `parentExe`, `parentPid`, `processes`; shared `EVIDENCE_KINDS` + `app_launched`, `processes_at_start`; teacher `describeEvent` lines and a "Programs" list in `EventsPanel`. The manual test was marked done by the user on 2026-10-26 (not run in the coding session). Decisions in decisions.md (M23).

### M24 Evidence buffer, app relaunch, tamper lock
- **Goal:** evidence survives an app kill or reboot. Heartbeat loss locks the student.
- **Touches:** service `buffer.rs` (AES-GCM, ack-based delete), helper `relaunch.rs`, app heartbeat watchdog → lock overlay + `agent_lost` critical, teacher unlock stub, `monitor.start/stop` tied to student state.
- **Accept:** killing ExamGuard → it relaunches within ~3 s and the events from the gap arrive with screenshots. Heartbeat loss → locked + critical event. Monitoring stops after submit.
- **Manual test:** on the laptop, kill ExamGuard from Task Manager, open Chrome while it's down, and confirm the events appear after the relaunch.
  - Steps (installed service, rebuilt with `pnpm dev:student:agent` so the new agent is installed): (1) join and start the exam; (2) kill the student app's Electron process in Task Manager; (3) open Chrome within 3 s and browse ~20 s; (4) the app comes back by itself within ~3–5 s (dev: only with a built app, see limitations) and resumes the exam; the teacher's Events list shows `focus_lost`/`still_outside` with pictures from the gap and "ExamGuard was closed and the agent started it again"; (5) `C:\ProgramData\ExamGuard\buffer\<id>\` empties once the events are stored, and a standard user cannot open the folder; (6) as admin `sc stop ExamGuardAgent` → about 5–11 s later the student sees "Your exam is locked", the roster shows `locked` with an Unlock button and a critical "Monitoring agent lost" event; `sc start ExamGuardAgent`, press Unlock → the overlay goes; (7) submit → `heartbeat.monitoring` turns false (service.log) and killing the app no longer relaunches it. Without the service: `EG_FAKE_AGENT_FAIL=lose pnpm dev:student` locks 15 s + 5 s after the start.
- **Built (2026-11-02):** Rust `buffer` (AES-256-GCM files, key, protected folder) under `evidence_queue` (`adopt` replaces `clear`), `relaunch` (pure `Relauncher`, `LaunchSpec`, command-line quoting), `session::launch_app_as_user` / `launch_app_same_user`, `pipe_server` reporting `app_linked`/`app_unlinked`, `link` ticker (lease + relaunch); shared `PipeLaunchSchema`, `AGENT_LOST_LOCK_MS`, `app_relaunched`, `agent_lost`, `UnlockAction`; server `StudentLock` + `/actions {type:'unlock'}`, severities; desktop `launchInfo`, `TamperWatch` + `createTamperLock`, `SessionClient.lockLocally`, fake agent `lose`, `ExamLockedOverlay`, roster Unlock. Decisions in decisions.md (M24). The user reported the manual test finished on 2026-11-02.

### M25 Clipboard and paste control
- **Goal:** the clipboard is cleared at start, and only text copied inside the exam can be pasted.
- **Touches:** student main clipboard clear, renderer copy/cut tracking (hash set), Monaco + textarea paste interception, `paste_blocked` event.
- **Accept:** pasting from Notepad is blocked and logged. Copy/paste between questions works.
- **Manual test:** copy from a browser, paste in the editor → blocked. Copy inside the exam → paste works.
  - Steps (`pnpm dev:teacher` + `pnpm dev:student`, fake agent): (1) copy text in Notepad before Start; after Start Ctrl+V in the editor inserts nothing (clipboard cleared); (2) copy from a browser, paste into the code editor, a written answer and the terminal → nothing is inserted, the amber notice shows, and the teacher's Events list shows "Paste from outside the exam blocked … in the code editor: "…"" (medium); (3) copy code in Q1 (also Ctrl+C with no selection, which copies the line), paste into Q2, a written answer, the Files editor and the terminal → works; (4) right-click → Paste in Monaco with outside text → blocked or nothing; (5) drag text from a browser into the editor → blocked; (6) hold Ctrl+V with outside text → about one event per 2 s with "(+N more)".
- **Built (2026-11-02):** shared `PasteBlockedReportSchema`, `paste_blocked`, `MONITORING_APP_EVENT_TYPES` + `EventViewSchema`; server `events?view=monitoring`, `paste_blocked` medium, `agent_lost` back to source `app`; desktop main `ClipboardClear`, `PasteReporter` (2 s throttle), `registerClipboardIpc`, `clipboard-read` permission denied; renderer `PasteGuard` + `usePasteGuard` on `ExamScreen`, the notice, the teacher event line. Decisions in decisions.md (M25).

### M26 [D] Second monitor + Task Manager / secure desktop
- **Goal:** detect monitor-count changes and Ctrl+Alt+Del / Task Manager.
- **Touches:** helper `monitors.rs`, `desktop.rs`; procwatch `taskmgr.exe` rule; system check reports monitors at join.
- **Accept:** plugging a monitor mid-exam → `monitor_changed`. Ctrl+Alt+Del → `secure_desktop`. Task Manager → `taskmgr_opened`.
- **Manual test:** on the laptop with an external monitor, press Ctrl+Alt+Del and open Task Manager.
  - Steps (installed service rebuilt with `pnpm dev:student:agent`, teacher on the dev PC): (1) start the exam with only the laptop screen; (2) plug in the external monitor and set Windows to "Extend" → within ~1–2 s the teacher's Events list shows "Screens changed: 1 → 2" (high) with a picture of both screens, and within ~10 s the roster shows "2 screens"; (3) press Ctrl+Alt+Del, then Cancel → "Security screen opened …" (medium); (4) press Ctrl+Shift+Esc → "Opened Task Manager" (medium) and no separate "Started Taskmgr.exe"; (5) unplug the monitor → "Screens changed: 2 → 1" (low), the chip goes; (6) submit, then start a new exam with the monitor already plugged in → "2 screens connected at the start" (medium). Without the laptop: `EG_FAKE_AGENT_MONITORS=2 pnpm dev:student` shows "2 screens" in the roster; `cargo test -p eg-agent` covers the rules.
- **Built (2026-11-02):** Rust `monitors` (`SM_CMONITORS`), `desktop` (`OpenInputDesktop` + name, access denied = secure), pure `screen_watch::ScreenWatch` (two-look debounce, start report, 5 s secure gap) polled every 500 ms from the `focus` timer (`Job` now carries kind + data), `procwatch::launch_kind` (`taskmgr_opened`), `EvidenceData.monitors/monitorsBefore/desktop`; shared evidence kinds + fields, `RosterEntry.monitors`; server severities and `SessionHub` screen count; desktop `describeEvent` lines, roster "N screens" chip, fake agent `EG_FAKE_AGENT_MONITORS`. Also removed the M19 spike "What the agent saw" panel (`spike-report.ts`, `agentReport`/`openAgentFolder` IPC, `AgentReportSchema`). Decisions in decisions.md (M26).

### M27 [D] Large text insertion detection
- **Goal:** flag one-shot insertions over 200 chars or 5 lines that weren't an allowed paste.
- **Touches:** Monaco `onDidChangeModelContent` + textarea input handler, `large_insertion` event with size.
- **Accept:** an AutoHotkey or typing-tool burst is flagged. Normal typing and internal paste aren't.
- **Manual test:** use a text-expander or `SendKeys` script to type 300 chars at once.
- **Built (2026-11-02, with M31/M32):** shared `LargeInsertionReportSchema` + limits (200 chars, 5 new lines, 25 ms key gap), `large_insertion` app event; renderer `InsertionWatch` (bursts by key `timeStamp`, paste allowance, Monaco and text-box adapters), `useInsertionWatch` + context for the code and Files editors, `usePasteGuard(onAllowed)`; main `insertion:large` IPC with `ThrottledReporter` (was `PasteReporter`); teacher event line. Decisions in decisions.md (M27).

### M28 Phase 4 integration — **Phase 4 demo**
- **Goal:** end-to-end on the laptop with the installed app (no service since M50) and a standard user account.
- **Touches:** fixes only.
- **Accept / demo:** a student on the laptop opens Chrome (ChatGPT) and WhatsApp (web or desktop) → the teacher sees logged events with the site, its address and screenshots; killing ExamGuard shows the student disconnected at once, and after a restart the events seen before are there.

> **CHECKPOINT after Phase 4.** Compare progress with available time. If behind, move [D] milestones (M26, M27, M34, M41, M44) to Stage 2 and log the decision in `decisions.md`.

---

### M29 SPIKE — Thumbnails for 200 simulated students
- **Goal:** prove the subscription model and server fan-out at scale.
- **Touches:** sim sends synthetic 15 KB JPEGs on `thumb.start`, server latest-frame cache + forwarding, a throwaway grid page.
- **Accept:** 200 sim students connected, a 30-visible page at 4 s → server CPU under ~15 % on the dev PC, teacher traffic ≈110 KB/s, page switch updates within one interval. Numbers recorded.
- **Manual test:** run the sim and watch Task Manager while flipping pages.
- **Built (2026-11-02, with M33):** kept as production code, no throwaway page (the grid is M33). Sim sends a 15 KB displayable JPEG every `intervalMs` on `thumb.start`; server `ThumbRelay` (latest frame per student in memory, start/stop by the union of the visible pages, `GET /thumbs/stats`). **Numbers** (dev PC, i5-13600K, server in its own Node process, 200 sim students in another, one teacher socket): 30 visible at 4 s → server CPU 1–2.5 % of one core, teacher 113 KB/s, 7.5 frames/s, every tile of a new page within 12 ms (a sim student's first frame goes at once; a revisited page is served from the cache within 6 ms); all 200 on one page → 3.7 % of one core, 754 KB/s. After unsubscribing, `streaming` is 0.

### M30 SPIKE — WebRTC live view on the LAN
- **Goal:** prove desktop capture → WebRTC → teacher renderer with signaling over the existing WS.
- **Touches:** student `live/` capture + peer, server `rtc.signal` relay, teacher test viewer.
- **Accept:** laptop screen visible on the teacher PC at ≥5 fps, <1 s latency, host candidates only, works with the teacher on Wi-Fi.
- **Manual test:** open a live view of the laptop and move a window.
- **Built (2026-11-03, with M34):** kept as production code. Checked on the dev PC with a scratch Electron harness around the built capture page and preload (real `desktopCapturer` source, sandboxed hidden window, permission only for that page): 10 open/close rounds, each 1280×720 VP8 at 8 fps within ~60 ms of the offer, host candidates with the real LAN address (mDNS hiding off), no page left over. Not run: laptop → teacher PC over the LAN/Wi-Fi (fps, latency; manual).

## Phase 5 — Live dashboard
*Done when: the teacher watches students live, sees alerts, and acts on them.*

### M31 Event classification, risk score, alert feed
- **Goal:** the server assigns severities from config, computes the risk score, and streams a filterable alert feed.
- **Touches:** `server/services/events/{classify,risk}.ts` + tests (high-severity app list, long-outside threshold), `alert` WS message, alert feed panel with severity filter.
- **Accept:** Chrome in focus → High. Short Notepad switch → Low. Risk score updates live. Feed filters work.
- **Manual test:** generate events from the laptop and the sim's scripted events, then filter by High.
- **Built (2026-11-02, with M27/M32):** server `services/events/{classify,risk,event-recorder}.ts` (replaces `placeholder-severity`); every event is stored through `EventRecorder` (agent evidence, app events, network, duplicate login); `exam_students.risk_score` grows per event; `SessionHub.eventStored` → WS `alert` + roster push; `events?minSeverity`; shared `AlertSchema`, `MONITORING_EVENT_TYPES` (renamed, + insertion/network/duplicate types), `severityAtLeast`, `DEFAULT_HIGH_SEVERITY_APPS`; teacher alert feed with severity and student filters, live over the socket (3 s polling removed). Decisions in decisions.md (M31).

### M32 Roster + student detail
- **Goal:** sortable roster (risk, name, status) and a student detail panel with event timeline + screenshots.
- **Touches:** dashboard page (TanStack Table), student detail drawer, screenshot viewer, outside-time totals.
- **Accept:** 200 sim rows sort smoothly. The timeline shows screenshots inline.
- **Manual test:** sort by risk with the sim running and open the laptop student's detail.
- **Built (2026-11-02, with M27/M31):** `MonitoringBoard` (hosting, running and after the exam; one teacher socket per page through `useRoster(examId, enabled)` with live alerts and a reconnect counter): `RosterTable` (TanStack sorting by risk (default), ID, name, status, outside), `StudentDetail` side panel (facts, Unlock, Terminal log, timeline with lazily loaded `ScreenshotThumb`s), `EventLine`; `RosterList` and `EndedTerminalLogs` removed. The 200-row sim check was not run. Decisions in decisions.md (M32).

### M33 Thumbnail grid
- **Goal:** paginated grid (25–30/page) streaming only the visible students.
- **Touches:** student main capture (`desktopCapturer`, 320 px JPEG) on `thumb.start/stop`, grid UI with sort and paging, built on the M29 learnings.
- **Accept:** only visible students send frames (check in server stats). Thumbnails aren't stored.
- **Manual test:** grid shows the laptop screen updating every ~4 s. Change page → its stream stops.
- **Built (2026-11-02, with M29):** shared `thumbs.ts` (binary kind 1, `thumb.start/stop`, `thumbs.subscribe`, `ThumbStats`); student main `ThumbCapture` + `captureScreenJpeg` (`desktopCapturer`, primary screen, 320 px, JPEG q50) streams only while asked **and** while monitoring (exam running, student active/locked); teacher `useRoster` takes binary frames into a `ThumbStore` (blob URLs, one tile re-renders per frame), `MonitoringBoard` Table/Screens toggle, `ThumbnailGrid` (30 per page, sort by risk/name/status, only connected students on the visible page stream, a hidden window streams nothing), `ThumbStatsLine` (streaming count and KB/s from `/thumbs/stats`). Laptop check not run.

### M34 [D] WebRTC live view
- **Goal:** click a student → a live view panel (max 2 open), built on M30.
- **Touches:** student `live/`, teacher live panel, `live.*` messages, auto-close after 60 s hidden.
- **Accept:** opening and closing 10 times leaves no leaked peer connections. Failure falls back to the fast thumbnail.
- **Fallback if deferred:** "fast thumbnail" mode in M33 (960 px every 1 s for the selected student).
- **Manual test:** open a live view of the laptop, close it, reopen it.
- **Built (2026-11-03, fallback only, with M36/M37):** the "fast thumbnail" mode. Shared `thumbs.focus` (at most 2 ids), `FAST_THUMB_*`; `ThumbRelay.focus` (a focus wins over a grid page: `thumb.start {1000 ms, 960 px}`, back to the grid values or `thumb.stop` after), teacher `useRoster.focusThumbs`, `FastThumbView` ("Live screen" in the student detail while running; streams only while the window is shown, closes after 60 s hidden). WebRTC (`live.*`, `rtc.signal`) is not built and waits for the M30 laptop spike; decide at that point whether to build it or keep the fallback.
- **Built (2026-11-03, WebRTC, with M30):** shared `live.ts` (`rtc.signal` with size limits, `live.request/stop/state/open/close/session`, page IPC schemas); server `LiveRelay` (at most 2 per teacher socket, relays only between the two ends of a known session, ends sessions on close, teacher socket close, student disconnect or re-welcome, hosting stop); student main `LiveViews` + `liveWindow.ts` (one hidden sandboxed child window per session with its own preload `live.cjs` and page `live.html`, `getUserMedia` chromeMediaSource desktop 1280 px / 8 fps, `media` permission only for those pages, destroyed on stop/failure/monitoring end/socket close, at most 2), `SessionClient.onLive/sendLive`, `disable-features=WebRtcHideLocalIpsWithMdns`; teacher `LiveChannel` on the roster socket and `LiveView` (receive-only peer, falls back to `FastThumbView` on failure or no video in 10 s, "Try live video again"). Laptop run not done (manual).

### M35 Per-student actions
- **Goal:** message/warning, lock/unlock, extend time, end exam (save + submit), reset session.
- **Touches:** action endpoint + `teacher_actions` log, student popups, lock overlay, deadline recompute, reset clears token/device.
- **Accept:** each action reaches the student within 1 s and is logged. Reset lets the student join from another PC.
- **Manual test:** run each action on the laptop student. Reset, then join the same ID from the dev-PC student profile.
- **Built (2026-11-02, with M29/M33):** shared `StudentActionSchema`/`StudentActionResultSchema`, `lockReason` in `SessionState`, WS `message` (with `sentAt`) and `ack`; migration 0012 `exam_students.lock_reason`; server `StudentActions` (route `POST /exams/:id/students/:sid/actions`, every action in `teacher_actions`), `TeacherMessages` (re-sent after each welcome until acked), `StudentLock` (agent or teacher lock), `SessionHub.kick`; the exam-wide `unlock` stub moved to the student route. Student app: `TeacherMessagePopup` (one at a time, above the lock screen), lock screen text by reason; the sim acks messages. Teacher: `StudentActionsPanel` in the student detail (message/warning, lock/unlock, +5/+10/+15 or custom minutes, end with confirm, reset with confirm). Laptop check not run.

### M36 Global actions + audit view — **Phase 5 demo**
- **Goal:** extend all, end all, broadcast, and a teacher action log view.
- **Touches:** global action endpoint, confirmation dialogs, audit log tab.
- **Accept / demo:** the teacher watches the laptop + 200 sim students, sees a Chrome alert from the laptop, opens its live view (or fast thumbnail), warns and locks the student, extends time for all, and ends the exam.
- **Built (2026-11-03, with M34 fallback and M37):** shared `extend_all` and `broadcast` in `ExamActionSchema` (+ results), `AuditEntry`/`AuditResponse`, `HostingInfo.deadline`/`extensionMin`; server `GlobalActions` (extend all only while running: `exams.global_extension_sec` plus a `state {deadline}` push to every working student; broadcast = an M35 message to every joined student), `GET /exams/:id/actions` (audit with student code and name), `host`/`start`/`stop_hosting`/`end_all {reason}` now logged; teacher `GlobalActionsPanel` in the hosting panel (message/warn everyone, +5/+10/+15/custom for all, each confirmed; "Ends at" line), `AuditLogPanel` on the board (closed by default, refreshes every 5 s while live). The Phase 5 demo with the laptop and 200 sim students was not run.

---

## Phase 6 — AI grading & results
*Done when: a finished exam is graded, reviewed, finalized, and exported.*

### M37 Provider interface, prompt, validation, Gemini adapter
- **Goal:** `GradingProvider` + versioned prompt + strict output validation, FakeProvider with fixtures, Gemini adapter.
- **Touches:** `server/services/grading/{provider,prompt,validate}.ts`, `providers/{gemini,fake}.ts`, `fixtures/grading/`, `scripts/record-fixture` (manual, uses the teacher key, never in tests).
- **Accept:** validation rejects awarded > max, non-half steps, wrong criteria and a total mismatch. All tests use the fake. Inputs contain only the anon ID.
- **Manual test:** run a one-answer smoke script against real Gemini with your key, then inspect the stored raw response.
- **Built (2026-11-03, with M34 fallback and M36):** `services/grading/{provider,prompt,validate,input}.ts`, `providers/{fake,gemini}.ts`, six hand-written fixtures in `apps/server/fixtures/grading/` (valid, fenced JSON, over-max then valid, two 429s then valid, never JSON, empty answer), `src/scripts/record-fixture.ts` (`pnpm record-fixture`, manual; it is also the smoke test). Validation returns half-units in the guide's order and short problem sentences for the repair hint. No real Gemini call was made; no pipeline, tables or UI yet (M38).

### M38 Grading pipeline + progress
- **Goal:** "Evaluate with AI" grades question by question with concurrency, retries, flagging and progress.
- **Touches:** migrations (grading_jobs, evaluations, answer_grades), `pipeline.ts`, resumable jobs, `grading.progress`, exam states Ended → Grading → In review, grading UI.
- **Accept:** with FakeProvider fixtures that include 429s and invalid JSON → retries happen, persistent failures become `needs_manual`, and a restart mid-job resumes.
- **Manual test:** grade a sim exam with the fake provider (dev toggle), then one small real run.
- **Built (2026-11-03, with M39 and M40):** migration 0013, `grading-service.ts` (queue, states, cancel, resume), `grade-answer.ts` (retries, repair hints, `needs_manual`), `pool.ts`, `provider-source.ts` (key asked from main over the process port; `EG_GEMINI_API_KEY` until M43), dev fake `providers/synthetic.ts` (`EG_FAKE_GRADER=1`), `grading.progress`, the Grading panel. Cancel is `POST /exams/:id/grading/cancel` for the whole exam. Tested with the fixtures (429s, invalid JSON, over max, refused key, restart mid-job, cancel); no real Gemini run yet.

### M39 Review screens
- **Goal:** per-question table and per-answer view (student answer + language vs sample, criteria, feedback, line notes, event timeline).
- **Touches:** review pages, Monaco read-only diff-like side-by-side view, low-confidence highlighting.
- **Accept:** all statuses are shown, and low confidence is highlighted. The timeline with screenshots is reachable from the answer.
- **Manual test:** browse a graded exam and open a low-confidence answer.
- **Built (2026-11-03):** `GET /exams/:id/review/:qid`, `GET /answers/:sid/:qid`, Review panel (question tabs, table sorted needs-manual and low confidence first, rows highlighted), answer view (read-only Monaco side by side with note lines marked, criteria, feedback, line notes, history, the student's event timeline with screenshots, previous/next).

### M40 Accept / edit + history
- **Goal:** the teacher accepts or edits marks and feedback, and the full history is kept.
- **Touches:** accept/edit endpoints writing teacher `evaluations` rows, status transitions (Verified/Modified), history panel.
- **Accept:** edits can't exceed criterion max. History shows every AI and teacher entry in order.
- **Manual test:** edit one criterion, accept another answer, and view the history.
- **Built (2026-11-03):** accept (ai_graded → verified) and edit (→ modified, every guide criterion, at most its max) as teacher rows in `evaluations`; only while in review (finalized refuses); history panel with raw responses and validation problems.

### M41 [D] Re-evaluate with instruction
- **Goal:** re-run the AI with a teacher instruction for one student or all students on a question.
- **Touches:** reevaluate endpoint + job kind, scope selector (include edited?), prompt instruction slot.
- **Accept:** by default Verified/Modified answers are skipped. New results are appended to history.
- **Manual test:** "also accept recursive solutions" on all → only unedited answers change.
- **Built (2026-11-03, with M42):** migration 0014 (`answer_grades.queued_job_id`), `grading/reevaluate.ts`, `reevaluateQueue.repo.ts`, `POST /exams/:id/grading/reevaluate`; queued answers keep their grade until the new one lands (cancel and failure change nothing, restart resumes). UI: "Re-evaluate Qn…" in the review table, "Re-evaluate this answer…" in the answer view, with the include-edited box. Tested with the fake (all / one / include edited / cancel / restart).

### M42 Finalize + CSV export — **Phase 6 demo**
- **Goal:** finalize locks marks, and CSV export produces the required columns.
- **Touches:** finalize endpoint (requires no `pending`/`needs_manual`, takes a backup), CSV builder (UTF-8 BOM for Excel), exports folder.
- **Accept / demo:** a finished exam is graded → reviewed → finalized → exported. The CSV opens correctly in Excel with marks per question, total, event counts by severity and outside time. Edits after finalizing are refused.
- **Built (2026-11-03, with M41):** `services/results/` (finalize with backup, `results-csv.ts`, export to `exports/`), `results.repo.ts`, `POST /exams/:id/finalize`, `GET /exams/:id/export.csv`, `POST /exams/:id/export`, IPC `exports:reveal`, Results panel (finalize, export, show in folder). Absent students get a line without marks; formula-looking cells are defused. Route test covers graded → reviewed → finalized → exported and the lock. Not opened in a real Excel yet; the full `pnpm test` passed.

---

## Phase 7 — Packaging & hardening
*Done when: one installer works on a fresh Windows PC; 200-student simulation passes.*

### M43 Settings screen
- **Goal:** change password, AI provider/key/model, default duration/monitoring/high-severity list, run limits, port, regenerate cert, manual backup.
- **Touches:** settings pages, `safeStorage` key storage in main, settings schema.
- **Accept:** the key is never visible after saving or present in DB/logs. Changed run limits reach students at the next exam.
- **Manual test:** change each setting, restart, and confirm it persisted. Search the data folder for the key text → not found.
- **Built (2026-11-03):** `packages/shared` `TeacherSettingsSchema` + `DEFAULT_SETTINGS`; server `SettingsService` (one row per section), `MaintenanceService` (backup, cert, regenerate refused while hosting), `GET/PATCH /settings`, `/settings/backup`, `/settings/cert`, `/settings/regenerate-cert`, `POST /auth/change`; migration 0015 (`exams.run_limits_json`, copied at hosting start, sent as `SessionState.runLimits`, used by the student `CodeRunner`); student port, Gemini model and grading pool size read from Settings; main `AiKeyStore` (`safeStorage` → `secrets.bin`, `EG_GEMINI_API_KEY` as dev fallback) with IPC; Settings page (password, AI + key, new-exam defaults, run limits, port + certificate, backup). Risk thresholds/points and a teacher value for the long wall time are still constants.

### M44 [D] Data folder relocation + retention
- **Goal:** move the data folder, and purge screenshots older than N days.
- **Touches:** move service (copy, verify, switch, delete old), retention job at startup.
- **Accept:** a move during non-hosting works and is refused while hosting. Purge nulls the paths.
- **Manual test:** move to another drive and restart. Set retention to 0 days on a test exam.
- **Built (2026-11-03):** shared `retention` settings section + `RetentionPurgeResult`, data folder IPC schemas, `release-data`/`data-released` process messages; server `ScreenshotRetention` (start + `POST /settings/retention/purge`, live exams skipped), `MaintenanceService.dataBusyReason` (hosting/running exam or unfinished grading job), `server.ts` closes the DB on release; main `DataFolder` (pointer `dataLocation.json`), `DataFolderMover` (space check, release, stop, copy, SHA-256 verify, switch, wait for `running`, delete old; rollback on failure), `ServerHost.releaseData/stopAndWait/whenRunning`, the AI key store and exports follow the folder; Settings "Screenshot retention" and "Data folder" sections. Not built: wiping run folders at exam end, log rotation, pruning old backups.

### M45 Installer: build + install type
- **Goal:** electron-builder NSIS installer with a Teacher/Student page and a silent `/TYPE=student|teacher`, bundling MinGW (C/C++ only) + MSYS2 pacman, npm, Python + pip, node-pty, eg-runner and eg-agent. One installer always contains everything.
- **Touches:** `apps/desktop/electron-builder.yml`, `resources/installer.nsh`, registry `InstallType`, fuses config (RunAsNode kept on, see decisions.md).
- **Accept:** a student install hides Teacher mode. A silent install works from an admin cmd. Installer and installed sizes are recorded in progress.md (target download ≤ 450 MB).
- **Manual test:** install both types on the laptop (uninstalling in between).
- **Built (2026-11-03):** `pnpm package` (`scripts/package-desktop.mjs`: build, `pnpm deploy` stage, electron-builder 26.18 with the local Electron), `apps/desktop/electron-builder.config.ts` (asar with node-pty + better-sqlite3 unpacked, agent/runner/toolchains as extra resources, MSYS2 locale/man/doc dropped, fuses with RunAsNode on), `resources/installer.nsh` (Teacher/Student page, `/TYPE=`, `InstallType` + `AppPath` in HKLM, 64-bit view); renderer-only packages moved to dev dependencies, `ws` to dependencies; an installed app expects the agent at `<install dir>\resources\eg-agent.exe`; agent logs moved to `%ProgramData%\ExamGuard\logs`. **Sizes (dev PC): installer 210 MB, installed 1178 MB** (toolchains 794 MB, app.asar 50 MB). Checked here: the NSIS script compiles (warnings as errors), the packed app starts in Teacher mode with its server (better-sqlite3 from the asar), node-pty + conpty.dll and the bundled gcc, Python and pacman run from the packed folder. Not run: an actual install (manual test). No app icon yet.

### M46 Installer: service, firewall, uninstall
- **Goal:** a student install registers and starts the agent service. A teacher install adds the program firewall rules. Uninstall removes everything.
- **Touches:** NSIS steps calling `eg-agent install/uninstall`, `netsh advfirewall` rules (teacher only), uninstall cleanup (keeps the teacher data folder unless ticked).
- **Accept:** a fresh standard-user login on a student install → agent running. The installer adds no firewall rules on student installs (`netsh advfirewall firewall show rule name=all` diff); internet-off filters (M21b) exist only during an exam.
- **Manual test:** fresh-ish laptop install as Student, dev PC as Teacher, full join.
- **Built (2026-11-03, with M45):** Student install runs `eg-agent --install` (now removes an earlier service from any path and waits until the SCM drops it; `--uninstall` is a no-op when none exists), aborts with exit code 3 if it fails; Teacher install adds `ExamGuard (TCP-In)` / `(UDP-In)` program rules (Domain + Private) and removes any agent; uninstall (and upgrade) removes the service and rules, a real uninstall also `HKLM\Software\ExamGuard` and `%ProgramData%\ExamGuard`; an unticked uninstaller component deletes the user's data (and a moved data folder's known entries). The app refuses in-app agent setup when installed. Not run: install/uninstall on a PC, the firewall-rule diff, a standard-user login (manual test).

### M47 Load test: 200 simulated students
- **Goal:** student-sim v3 runs a full exam: join, autosave, events with screenshots, thumbnails on page, disconnects, submit.
- **Touches:** sim scenarios + metrics report (CPU, RAM, event lag, save lag, bandwidth), perf fixes.
- **Accept:** 200 students for 30 min on the dev PC (teacher) with no lost saves or events, p95 save ack < 1 s, alert lag < 2 s. The results table is recorded in progress.md.
- **Manual test:** `pnpm sim -- --students 200 --scenario full --minutes 30`, plus the laptop as a real student.
- **Built (2026-11-03):** sim v3 `--scenario full` (`run-full.ts`): autosave 10 s, agent-style events every ~2 min (`focus_lost` with a 150 KB screenshot, `still_outside`, `focus_returned`, re-sent until acked), a drop about every 5 min, submits in the last minute, Markdown report with pass/fail. Without `--host` it forks `apps/server/dist/scripts/load-host.js` (own Node process: exam for N students + spare IDs 9001–9005 for real students, CPU/RSS/event-loop samples, DB counts over IPC, `LoadHost*` schemas in shared) and a teacher socket (30 thumbnails, page flip every 30 s, alert lag). **Result (dev PC, 200 × 30 min):** all checks pass; numbers in progress.md. No perf fix was needed. Laptop as a real student not run (manual).

### M48 Crash-recovery tests
- **Goal:** a scripted and checklist-based verification of every recovery path.
- **Touches:** integration tests (server restart mid-exam, deadline during downtime, duplicate replays), manual checklist in `docs/progress.md`.
- **Accept:** server kill, teacher app kill, student app kill, laptop power-off, cable pull, and agent helper kill all end with no lost work or evidence and correct timers.
- **Manual test:** follow the checklist with the laptop + sim.
- **Built (2026-11-03):** `testing/restartableExam.ts` (stops and rebuilds the server on the same data folder as `server.ts` does) and `sockets/recovery.socket.test.ts`: session, PIN, certificate and deadline survive a restart; replayed saves and events (with screenshot) are acked and stored once, outside time counted once; a re-join from the same PC gets its saves; a deadline that passes during downtime ends the exam at the restart with the saves made in time. Manual checklist in progress.md (not run).

### M49 Hardening + lab-IT README — **Phase 7 demo / Stage 1 done**
- **Goal:** security pass and the lab-IT README.
- **Touches:** review rate/size limits, CSP, DevTools off, IPC surface, dependency audit, `docs/lab-it-readme.md` (install, silent flags, SmartScreen/AV, firewall, mDNS/subnet, uninstall).
- **Accept / demo:** one installer works on a freshly reset Windows PC (laptop) as Student and on the teacher PC, and the M47 run passes on the final build. Every requirements §3 objective is ticked in progress.md.
- **Built (2026-11-03):** security pass: renderer permissions allow-listed (`clipboard-sanitized-write`, `fullscreen`), dev renderer URL ignored when packaged, limits/CSP/DevTools/IPC reviewed (decisions M49), Electron 44.10.1 (eMudhra cert advisory) and DOMPurify ≥ 3.4.17 override (Monaco); `pnpm audit` leaves only build-time `minimatch`. `docs/lab-it-readme.md` written. Demo (fresh-PC installs) not run.

### M50 Remove Rust: monitoring in the student app, reference layout
- **Goal:** no Rust and no control of the student PC: the student app monitors by itself (get-windows, a C# UI Automation reader for Chrome/Edge addresses, Electron screens and capture); the internet switch, agent service, tamper lock and relaunch go; code runs without the Job Object launcher; `apps/desktop` follows the WorkPulse reference layout.
- **Touches:** shared `monitoring.ts` (replaces `agent-pipe.ts`), `MonitorStatus` / `monitor.status` / `monitor_required`, protocol major 2; server `monitor` source, site-aware classifier, migration 0016, internet switch and `agent_lost` lock removed; desktop `tracking/`, `screenshots/`, `runner/killTree.ts` + `cmdHost.ts`, `resources/SiteReader.cs` + `scripts/build-site-reader.mjs`; renderer agent gate and internet control removed, site + address in event lines; installer without the service; camelCase feature folders and `src/renderer/src`.
- **Accept:** `agent/` and Cargo files are gone; switching to Chrome on ChatGPT logs `focus_lost` with `chatgpt.com`, the full address and a screenshot; Notepad started mid-exam logs `app_launched`; a second screen, the lock screen and Task Manager are logged; Run works for C, C++, Python and JS with Stop and the time limit ending the whole tree; the teacher has no internet switch.
- **Manual test:** `pnpm dev:teacher` + `pnpm dev:student` (127.0.0.1): start an exam, switch to Chrome on chatgpt.com and to an InPrivate Edge window, open Notepad, lock the PC with Win+L, open Task Manager; check the teacher's Events list (site, Address button, screenshots, severities) and the roster. Then Run a C program with `while(1);` and press Stop.
- **Built (2026-11-12):** all of the above; unit tests for the policy, tracker, launches, site reader, inside check, self-check, cmd host and the runner; the real-run e2e tests answer ConPTY's DA1 query like xterm.js. Not run: the manual test and a packaged build.

### M51 UI on shadcn/ui, light and dark
- **Goal:** every screen built from shadcn/ui components on one token theme (slate + the ExamGuard blue), with light and dark mode; no behavior change.
- **Touches:** `renderer/src/styles/global.css` (tokens, `success`/`warning`/`info`), `components/ui/*` (forwardRef versions of button, input, textarea, label, card, badge, alert, select, checkbox, switch, radio-group, tabs, tooltip, dialog, alert-dialog, sheet, dropdown-menu, table, scroll-area, progress, collapsible, sonner, sidebar); `components/common/` (ConfirmProvider + `useConfirm`, FormField, ToggleField, OptionSelect, PageHeader, EmptyState, ErrorAlert, KeyValueList, Hint, Spinner, CenteredScreen, AppMark); every page and component restyled; teacher shell on the Sidebar with a Home page; ExamDetail as status card + Questions/Monitoring/Grading tabs; shared `app/theme.ts`, main `settings/themeStore.ts` + `themeIpc.ts`, preload `getTheme/setTheme`, Settings → Appearance.
- **Accept:** no `window.confirm`, native select/checkbox/radio/table or hard-coded colour classes left in the renderer; System/Light/Dark switches the app and the title bar at once and survives a restart; Monaco follows the theme; tab switches keep xterm, Monaco and the monitoring streams mounted.
- **Built (2026-11-12):** all of the above. Checked in the built app with throwaway profiles: mode select (dark and light, switched through `setTheme`), find exam with a discovered host, security code card, join form. Not checked by running: the teacher screens after login (the dev teacher instance held ports 47820/47821).

### M52 Separate Teacher and Student apps
- **Goal:** two apps from one codebase so each carries only what it needs (user's decision, 2026-11-12).
- **Built (2026-11-12):** `--mode teacher|student` → `__EG_APP__`; `main/teacher/startTeacher.ts`, `main/student/startStudent.ts`; preload `exposedIn`; no mode choice, install type, `mode.json` or HKLM key; `FLAVORS` + `keepClosure` pruning; `teacher.nsh` / `student.nsh`; `pnpm package --app`. Teacher 419 MB installed (RunAsNode off), Student 1,112 MB after M55. Packed student app checked (opens on Find exam, no teacher API). Not run: installing either installer.

### M53 Practice exam
- **Built (2026-11-12):** migration 0017 `exams.practice`; monitoring off in the session state, events not recorded, Ready check without criteria/sample answers, grading refused (`practice_exam`); Practice toggle and badge, no Grading tab; student practice notice and badge.

### M54 Lobby readiness check
- **Built (2026-11-12):** `readiness.report`; student self-test (C, C++, Python, JS hello programs + 500 MB free) once per lobby, retried after a minute only on a problem; roster "Setup problem"/"Checking…", "N of M ready"; lobby checklist; the sim reports ready. Real-toolchain test passes on the dev PC.

### M55 Smaller student toolchains
- **Built (2026-11-12):** removed `lto1.exe` (`-flto` no longer works) and the `x86_64-w64-mingw32-*` driver copies; MSYS2 `zoneinfo` and `bash-completion` filtered from the package. Kept: the TLS/crypto DLLs (libcurl, libzip and libarchive use them) and `ensurepip` (`python -m venv`). MinGW 546 → 490 MB, Student 1,161 → 1,112 MB installed.

### M56 Exam timer on the teacher app
- **Built (2026-11-12):** `TeacherExamTimer` in the Hosting card (above the tabs), red in the last five minutes, "+N min". Not done: per-student end times in the roster (the roster has no per-student deadline).

### M57 Submit, then turn off the PC
- **Built (2026-11-12):** receipt and exam-ended screens offer "Shut down this PC" (confirm → `shutdown /s /t 5`; main refuses before a receipt or the exam's end); roster "submitted · PC off"; Hosting "N submitted (M PCs off)". `network_lost` was already raised only for active or locked students.

### M58 Pause the exam; add questions and files mid-exam
- **Goal:** the teacher pauses a running exam at any moment (students see "Your teacher paused the exam" and cannot type; the timer stops and the time is given back), and adds questions or attaches files while the exam is hosted or running (user's request, 2026-11-13).
- **Built (2026-11-13):** migration 0018 `paused_at`/`paused_ms`; `pause`/`resume` exam actions, `pausedAt` in the session state and hosting info, `StudentDeadlines.effective` (the pause going on counts in the watcher and answer intake); question create and file upload accepted while hosting/running (complete question only, new file names only), pushed as `state {questions}` / `state {examFiles}`; student pause overlay over an inert exam (also used for the lock now), frozen timer, "Your teacher added Question N" notice; teacher Pause/Resume button, paused timer and Hosting card, add buttons while live, audit lines; protocol major 4. Not run: the manual test.
- **Manual test:** `pnpm dev:teacher` + `pnpm dev:student`: start an exam, Pause (student screen covered, typing does nothing, both timers frozen), wait a minute, Resume (the end time moves one minute later); while running add a written question and a file (the question appears with a notice, the file lands in the project folder); try to edit an old question (refused).

### M59 Security fixes (audit, 2026-11-19)
- **Built:** the join's fingerprint code is computed from the presented certificate (a rogue host could echo the real code); `not_joined` students are refused at hello; exam-file ids are plain ids only; the run folder no longer counts as "inside" by path; `--profile` is dev-only; the student app opens no external links; event dedupe keys include the student; login failures are counted before the password check, a good join forgives one failure, logout closes teacher sockets.

### M60 Pause, submit and session correctness (audit, 2026-11-19)
- **Built:** the server refuses Submit while paused (the app re-sends it on resume; saves are still taken, see decisions 2026-11-20); the terminal's timed window moves by the pause; ending while paused keeps the pause length; `sessionExit` never ends a paused exam; an invalid frame after hello is dropped (no reconnect loop), readiness `ms` is monotonic and a report needs every check; Leave clears the session client, closes the terminal and stops the runner (also on exam end and quit); a final close settles Submit; a receipt keeps unsent evidence and Shut down waits up to 10 s for it; ended practice exams can be deleted and record no transcript; guarded hosting start and grading start, a cancelled grade is not written; hub maps cleared; renderer wording fixes; the sim follows pauses, added questions and the server clock.

### M61 Offline durability (audit, 2026-11-19)
- **Built:** past its cap the answer outbox drops an outdated save, never a buffer's newest; the offline queue and the session file are rewritten atomically (temp + fsync + rename) and appends are fsynced within 250 ms and on quit; unacked screenshots are capped at 50 MB.

### M62 Server hardening (audit, 2026-11-19)
- **Built:** student and teacher socket handlers, the deadline watcher and the terminal timer catch their errors; `uncaughtException`/`unhandledRejection` are logged; per-socket token buckets for `event`, `transcript`, `readiness.report`; after a restart a running exam waits 60 s for the apps to reconnect before auto-submitting (instead of crediting downtime, since students keep working offline).

### M63 Monitor watchdog (audit, 2026-11-19)
- **Built:** timeouts on reading the window in front, the window list, the site and screen captures; the evidence chain survives a failing step; `monitor_stalled` (medium) after 15 s without a finished read and `monitor_recovered` after; the roster shows "Not monitored" while stalled.

### M64 Submit status and clock UX (audit, 2026-11-19)
- **Built:** the server clock is anchored on the monotonic clock, seeded from the welcome, re-sampled each minute; `useTick` re-renders the exam screen only when "time is up" or the paste notice flips; the Submit state (sending, waiting for the connection, refused + Try again) stays in the toolbar and Submit is disabled while one is pending; the pause overlay shows how long it has lasted, the time left and the link state.

### M65 Per-student answer sheet and live answers (user's request, 2026-11-20)
- **Built:** `GET /exams/:id/students/:sid/answers` (final answers with receipt and grade once submitted, else the newest autosave per question); Monitoring tab → student → **Answers** opens `StudentAnswersDialog` (every question, code in a read-only Monaco, refreshed every 10 s while the student is still writing). Works during and after the exam and for practice exams.

### M66 Teacher copy-paste switch (user's request, 2026-11-20)
- **Built:** per-exam `pasteAllowed` (migration 0019, default off), set in the exam settings or live from the hosting panel (`{type:'paste', allowed}` action) for every student; while on, the student app lets outside pastes through unlogged and skips the clipboard clear at start. Manual: host, paste text copied in Notepad (blocked), switch on (pasted), switch off (blocked again).

### M67 Teacher fullscreen switch (user's request, 2026-11-27)
- **Built:** per-exam `fullscreen` (migration 0020, default on), set in the exam settings or live from the hosting panel (`{type:'fullscreen', required}` action) for every student; off, the student exam window leaves fullscreen and is maximized as a normal window that can be minimized and resized, still not closable (`ExamLock`). Manual: host, join, switch off (window can be minimized, Alt+F4 still blocked), switch on (restored to fullscreen).

### M68 Password recovery and Zinc theme (user's request, 2026-12-04)
- **Built:** three recovery questions at first setup and in Settings (migration 0021), **Forgot password?** on the login screen; colours moved to shadcn's Zinc base with the Blue theme. Manual: set up a fresh profile, log out, reset by the questions with different capitals; set the questions on an existing profile in Settings; look through both apps in light and dark.

### M69 More AI providers (user's request, 2026-12-04)
- **Built:** Settings → AI grading chooses Google Gemini, OpenAI or a compatible service (base URL), or a local Ollama model; one saved key per provider (`EG_OPENAI_API_KEY` is the OpenAI dev fallback). Adapters in `services/grading/providers/` (`openai.ts`, `ollama.ts`) use plain `fetch`. **Test connection** (also run after saving the settings or a key) sends one tiny request and says whether it worked. Manual: grade a finished exam with each provider you have.

---

## Stage 2 (not broken down)
Java support (trimmed JDK, jars in `workspace/lib`) · code typing replay · similarity/plagiarism check · optional strict mode · per-student terminal toggle · package cache on the teacher PC for labs without internet · VM/remote-desktop/USB detection · app integrity/tamper checks · PDF reports and releasing results to students · question bank · MCQ questions · multiple teachers/admin role · analytics across exams · plus any [D] milestones deferred at the checkpoint. (Python and the interactive terminal moved into Phase 3 on 2026-10-21; Java stays here.)
