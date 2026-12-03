import {
  STUDENT_API_PORT,
  WS_CLOSE,
  monitorPolicyFor,
  toStudentQuestion,
  type HostingInfo,
  type SessionState,
  type StartResult,
  type TeacherSettings,
} from '@examguard/shared';
import type { StudentDeadlines } from '../exams/student-deadlines.js';
import type { FinalAnswerRepo } from '../../db/repositories/finalAnswer.repo.js';
import type { SubmissionService } from '../submissions/submission-service.js';
import type { AnswerWriter } from '../answers/answer-writer.js';
import { createDropLogger } from '../answers/drop-logger.js';
import { EvidenceIntake } from '../screenshots/evidence-intake.js';
import type { EventRecorder } from '../events/event-recorder.js';
import { ScreenshotStore } from '../screenshots/screenshot-store.js';
import type { AnswerRepo } from '../../db/repositories/answer.repo.js';
import type { EventRepo } from '../../db/repositories/event.repo.js';
import type { ExamFileService } from '../exam-files/exam-file-service.js';
import type { ExamRepo } from '../../db/repositories/exam.repo.js';
import type { ExamStudentRepo } from '../../db/repositories/examStudent.repo.js';
import type { QuestionRepo } from '../../db/repositories/question.repo.js';
import type { TeacherActionRepo } from '../../db/repositories/teacherAction.repo.js';
import type { TerminalLogRepo } from '../../db/repositories/terminalLog.repo.js';
import type { TerminalRepo } from '../../db/repositories/terminal.repo.js';
import { JoinService } from '../join/join-service.js';
import { assertTransition } from '../exams/exam-state.js';
import { readyProblems } from '../exams/ready-check.js';
import { buildStudentApp } from '../../studentApp.js';
import type { HttpListener } from '../../utils/httpListener.js';
import { loadOrCreateCert } from '../../utils/tls/cert.js';
import { lanAddresses } from '../../utils/tls/lanAddresses.js';
import { advertiseOverMdns, type Advertise } from './mdns-advertiser.js';
import type { SessionHub } from '../../sockets/sessionHub.js';
import type { ThumbRelay } from '../../sockets/thumbRelay.js';
import type { LiveRelay } from '../../sockets/liveRelay.js';
import type { ConnectionEvents } from './connection-events.js';
import { generatePin } from '../../utils/pin.js';
import { HostingError } from './hosting-error.js';
import { DeadlineWatcher } from './deadline-watcher.js';
import { GlobalActions } from './global-actions.js';
import { StudentActions } from './student-actions.js';
import { StudentLock } from './student-lock.js';
import { TeacherMessages } from './teacher-messages.js';
import { TerminalSwitch } from './terminal-switch.js';

export { HostingError };

/** After a restart, a running exam waits this long for the apps before auto-submitting (M62). */
export const RESTART_RECONNECT_MS = 60_000;

export interface HostingManagerDeps {
  exams: ExamRepo;
  questions: QuestionRepo;
  students: ExamStudentRepo;
  events: EventRepo;
  /** Classifies, stores and announces every event (M31). */
  recorder: EventRecorder;
  terminals: TerminalRepo;
  terminalLogs: TerminalLogRepo;
  /** Stored versions (the `saved` list in the session state) and the batch writer for new ones. */
  answers: AnswerRepo;
  answerWriter: AnswerWriter;
  /** Final answers: the receipt in the session state. */
  finals: FinalAnswerRepo;
  /** Per-student deadlines and the time-up grace. */
  deadlines: StudentDeadlines;
  /** Submit, auto-submit and the teacher's end all go through it. */
  submissions: SubmissionService;
  actions: TeacherActionRepo;
  /** The teacher's exam files: the manifest in the session state and the download route. */
  examFiles: ExamFileService;
  /** Live student sockets and teacher subscribers. */
  hub: SessionHub;
  /** Raises `network_lost` / `network_restored`; the hub feeds it. Cleared when hosting stops. */
  connections?: ConnectionEvents;
  /** Grid thumbnail fan-out (M29, M33). Its cache is dropped when hosting stops. */
  thumbs?: ThumbRelay;
  /** WebRTC live view signaling (M30, M34). Its sessions end when hosting stops. */
  liveViews?: LiveRelay;
  dataDir: string;
  /** The teacher's run limits and student port (M43), read at each hosting start. */
  settings?: () => Pick<TeacherSettings, 'runLimits' | 'server'>;
  /** Tests use 0 (any free port) and 127.0.0.1. Wins over the Settings port. */
  port?: number;
  host?: string;
  /** Called when the listener opens or closes; main blocks sleep while it is open. */
  onActive?: (active: boolean) => void;
  now?: () => number;
  addresses?: () => string[];
  makePin?: () => string;
  /** mDNS advertising; tests pass a fake. */
  advertise?: Advertise;
  /** Student socket timings; tests shorten them. */
  socketTimings?: { helloTimeoutMs?: number; idleMs?: number };
  /** After a restart, how long a running exam waits for the apps before auto-submitting (M62). */
  restartReconnectMs?: number;
}

interface Active {
  examId: string;
  pin: string;
  fpCode: string;
  app: HttpListener;
  port: number;
  stopAdvertising: () => void;
}

/** Owns the student HTTPS listener: open only while an exam is `hosting`. */
export class HostingManager {
  private active: Active | null = null;
  private readonly now: () => number;
  /** The teacher's exam terminal switch. */
  readonly terminal: TerminalSwitch;
  /** The teacher's lock and unlock (M35). */
  readonly locks: StudentLock;
  /** Teacher messages and warnings, re-sent until the student's app shows them (M35). */
  readonly messages: TeacherMessages;
  /** The teacher's per-student actions (M35). */
  readonly studentActions: StudentActions;
  /** Extra time for everyone and the broadcast (M36). */
  readonly globalActions: GlobalActions;
  private readonly watcher: DeadlineWatcher;

  constructor(private readonly deps: HostingManagerDeps) {
    this.now = deps.now ?? Date.now;
    this.terminal = new TerminalSwitch({
      terminals: deps.terminals,
      actions: deps.actions,
      hub: deps.hub,
      examState: (id) => deps.exams.get(id)?.state,
      pausedAt: (id) => deps.exams.timing(id)?.pausedAt ?? null,
      now: this.now,
    });
    this.locks = new StudentLock({
      students: deps.students,
      hub: deps.hub,
      examState: (id) => deps.exams.get(id)?.state,
    });
    this.messages = new TeacherMessages({ hub: deps.hub, now: this.now });
    this.studentActions = new StudentActions({
      students: deps.students,
      actions: deps.actions,
      hub: deps.hub,
      locks: this.locks,
      messages: this.messages,
      submissions: deps.submissions,
      deadlines: deps.deadlines,
      examState: (id) => deps.exams.get(id)?.state,
      now: this.now,
    });
    this.globalActions = new GlobalActions({
      exams: deps.exams,
      students: deps.students,
      actions: deps.actions,
      hub: deps.hub,
      messages: this.messages,
      deadlines: deps.deadlines,
      terminal: this.terminal,
      now: this.now,
    });
    this.watcher = new DeadlineWatcher({
      deadlines: deps.deadlines,
      submissions: deps.submissions,
      onTick: (examId) => this.terminal.check(examId),
      endExam: (examId) => this.endExam(examId, 'time_up'),
      now: this.now,
    });
  }

  /** ready → hosting. Re-checks readiness, since questions stay editable in `ready`. */
  async start(examId: string): Promise<HostingInfo> {
    const { exams, questions } = this.deps;
    const exam = exams.get(examId);
    if (!exam) throw new HostingError(404, 'not_found', 'Exam not found');
    if (this.active || exams.hostedExam() || exams.runningExam()) {
      throw new HostingError(409, 'already_hosting', 'An exam is already being hosted');
    }
    if (exam.state !== 'ready') {
      throw new HostingError(409, 'invalid_state', `A ${exam.state} exam cannot be hosted`);
    }
    assertTransition(exam.state, 'hosting');
    const problems = readyProblems(exam, questions.list(exam.id));
    if (problems.length > 0) {
      throw new HostingError(422, 'not_ready', 'The exam is not ready yet', { problems });
    }
    const pin = (this.deps.makePin ?? generatePin)();
    const opened = await this.open(exam.id, pin);
    const hosted = exams.startHosting(
      exam.id,
      pin,
      this.now(),
      this.deps.settings?.().runLimits ?? null,
    );
    if (!hosted) {
      // Changed or deleted while the listener opened (M60): give the listener back.
      await this.close();
      throw new HostingError(409, 'invalid_state', 'The exam changed while hosting started');
    }
    this.audit(exam.id, 'host', {});
    return this.describe(opened);
  }

  /** hosting → ready, and the listener closes. */
  async stop(examId: string): Promise<void> {
    const { exams } = this.deps;
    const exam = exams.get(examId);
    if (!exam) throw new HostingError(404, 'not_found', 'Exam not found');
    if (exam.state !== 'hosting') {
      throw new HostingError(409, 'invalid_state', `A ${exam.state} exam is not being hosted`);
    }
    assertTransition(exam.state, 'ready');
    await this.close();
    exams.stopHosting(exam.id, this.now());
    this.audit(exam.id, 'stop_hosting', {});
  }

  /** hosting → running. Everyone in the lobby becomes active and gets the questions and deadline. */
  startExam(examId: string): StartResult {
    const { exams, students, hub } = this.deps;
    const exam = exams.get(examId);
    if (!exam) throw new HostingError(404, 'not_found', 'Exam not found');
    if (exam.state !== 'hosting' || this.active?.examId !== examId) {
      throw new HostingError(409, 'invalid_state', `A ${exam.state} exam cannot be started`);
    }
    assertTransition(exam.state, 'running');
    const startedAt = this.now();
    exams.startRunning(examId, startedAt);
    this.audit(examId, 'start', {});
    this.terminal.examStarted(examId, startedAt);
    for (const id of students.activateAllInLobby(examId, startedAt)) hub.changed(id);
    hub.broadcast((id) => ({ t: 'state', state: this.sessionState(id) }));
    const deadline = this.deps.deadlines.forStudent(examId, null);
    if (deadline === null) throw new Error('Running exam has no start time');
    this.watcher.start(examId);
    return { ok: true, startedAt, deadline };
  }

  /**
   * running → ended, by the teacher (`manual`) or because the last deadline and its grace passed.
   * Everyone still working gets their final answers first (`ended_by_teacher` after a manual end),
   * students get the `ended` state, then the listener closes.
   */
  async endExam(examId: string, reason: 'manual' | 'time_up' = 'manual'): Promise<void> {
    const { exams, hub, submissions } = this.deps;
    const exam = exams.get(examId);
    if (!exam) throw new HostingError(404, 'not_found', 'Exam not found');
    if (exam.state !== 'running') {
      throw new HostingError(409, 'invalid_state', `A ${exam.state} exam cannot be ended`);
    }
    assertTransition(exam.state, 'ended');
    this.watcher.stop();
    // Ending a paused exam ends the pause too; the audit log keeps its length (M60).
    const pausedAt = exams.timing(examId)?.pausedAt ?? null;
    if (pausedAt !== null) {
      this.audit(examId, 'resume', { pausedSec: Math.round((this.now() - pausedAt) / 1000) });
    }
    submissions.finalizeAll(examId, reason === 'manual' ? 'teacher_end' : 'time_up');
    exams.endRunning(examId, this.now());
    // The exam-wide end (M36): by the teacher, or by the server at time up.
    this.audit(examId, 'end_all', { reason });
    hub.broadcast((id) => ({ t: 'state', state: this.sessionState(id) }));
    await this.close();
  }

  /**
   * What a student's client should show right now. A student still in the lobby of a running
   * exam (a late joiner) becomes active here.
   */
  sessionState(studentId: string): SessionState {
    const { exams, students, questions, hub } = this.deps;
    const student = students.findById(studentId);
    if (!student) throw new Error(`Student ${studentId} not found`);
    const exam = exams.get(student.examId);
    const running = exam?.state === 'running';
    let state = student.state;
    if (running && state === 'lobby' && students.activate(studentId, this.now())) {
      state = 'active';
      hub.changed(studentId);
    }
    return {
      examState: exam?.state ?? 'hosting',
      studentState: state,
      deadline: running ? this.deps.deadlines.forStudent(student.examId, studentId) : null,
      graceSec: Math.round(this.deps.deadlines.graceMs(student.examId) / 1000),
      questions: running ? questions.list(student.examId).map(toStudentQuestion) : undefined,
      saved: this.deps.answers.savedFor(studentId),
      locked: state === 'locked',
      pausedAt: running ? this.deps.deadlines.pausedAt(student.examId) : null,
      lockReason: state === 'locked' ? 'teacher' : null,
      // A practice exam (M53) runs without the monitor, thumbnails or live view.
      monitoring: running && !exam?.practice,
      ...(running && exam && !exam.practice
        ? { monitoringPolicy: monitorPolicyFor(exam.monitoring) }
        : {}),
      practice: exam?.practice ?? false,
      terminal: this.terminal.state(student.examId),
      filesEnabled: exam?.filesEnabled ?? true,
      pasteAllowed: exam?.pasteAllowed ?? false,
      fullscreen: exam?.fullscreen ?? true,
      runLimits: exams.runLimits(student.examId),
      examFiles: exam?.filesEnabled ? this.deps.examFiles.list(student.examId) : [],
      receipt: this.deps.finals.receiptFor(studentId),
    };
  }

  /**
   * The teacher added a question to a hosted or running exam (M58). Students already working get
   * the whole list at once; the lobby gets it at Start as usual.
   */
  questionAdded(examId: string, questionId: string): void {
    const exam = this.deps.exams.get(examId);
    this.audit(examId, 'add_question', { questionId });
    if (exam?.state !== 'running') return;
    const questions = this.deps.questions.list(examId).map(toStudentQuestion);
    for (const s of this.deps.students.working(examId)) {
      this.deps.hub.sendTo(s.id, { t: 'state', state: { questions } });
    }
  }

  /**
   * The teacher attached a file to a hosted or running exam (M58). Every connected student gets the
   * new list: the lobby downloads it, a running exam copies it into the project folder.
   */
  examFileAdded(examId: string, name: string): void {
    const exam = this.deps.exams.get(examId);
    this.audit(examId, 'add_file', { name });
    if (!exam?.filesEnabled || (exam.state !== 'hosting' && exam.state !== 'running')) return;
    const examFiles = this.deps.examFiles.list(examId);
    this.deps.hub.broadcast(() => ({ t: 'state', state: { examFiles } }));
  }

  info(examId: string): HostingInfo | null {
    return this.active?.examId === examId ? this.describe(this.active) : null;
  }

  /** After a server restart: reopen the listener for an exam still `hosting` or `running`, same PIN. */
  async resume(): Promise<void> {
    const { exams } = this.deps;
    const hosted = exams.hostedExam() ?? exams.runningExam();
    try {
      if (hosted && !this.active) await this.open(hosted.exam.id, hosted.pin);
    } finally {
      // Deadlines are enforced even if the listener could not reopen (port taken, say): the
      // answers already stored are finalized on time (M60).
      if (hosted?.exam.state === 'running') {
        // The apps kept working while the server was down; give them a moment to reconnect and
        // send what they queued before anyone is auto-submitted (M62).
        this.deps.deadlines.allowLateUntil(
          hosted.exam.id,
          this.now() + (this.deps.restartReconnectMs ?? RESTART_RECONNECT_MS),
        );
        this.watcher.start(hosted.exam.id);
        this.terminal.arm(hosted.exam.id);
      }
    }
  }

  async close(): Promise<void> {
    const active = this.active;
    this.watcher.stop();
    this.terminal.disarm();
    // Saves already received are written before the exam can move on.
    this.deps.answerWriter.flush();
    if (!active) return;
    this.active = null;
    active.stopAdvertising();
    this.deps.hub.closeAll(WS_CLOSE.notHosting, 'not_hosting');
    await active.app.close();
    this.deps.students.resetConnections();
    // The sockets closed because we stopped, not because a student lost the network.
    this.deps.connections?.reset();
    this.deps.thumbs?.reset();
    this.deps.liveViews?.reset();
    this.messages.reset();
    this.deps.onActive?.(false);
  }

  private async open(examId: string, pin: string): Promise<Active> {
    const cert = await loadOrCreateCert(this.deps.dataDir);
    // No socket survives a restart, so any leftover flag is stale.
    this.deps.students.resetConnections();
    const join = new JoinService({
      exams: this.deps.exams,
      students: this.deps.students,
      recorder: this.deps.recorder,
      now: this.now,
      onChange: (id) => this.deps.hub.changed(id),
      target: () => ({ examId, pin, fingerprint: cert.fingerprint }),
    });
    const app = buildStudentApp({
      cert,
      join,
      students: this.deps.students,
      files: { exams: this.deps.exams, files: this.deps.examFiles },
      answers: this.deps.answers,
      current: () => {
        const exam = this.deps.exams.get(examId);
        if (!exam) return null;
        return { examTitle: exam.title, state: exam.state === 'running' ? 'running' : 'hosting' };
      },
      live: {
        hub: this.deps.hub,
        students: this.deps.students,
        recorder: this.deps.recorder,
        terminalLogs: this.deps.terminalLogs,
        answers: {
          exams: this.deps.exams,
          students: this.deps.students,
          questions: this.deps.questions,
          deadlines: this.deps.deadlines,
          writer: this.deps.answerWriter,
          now: this.now,
          onDropped: createDropLogger((line) => console.warn(line), this.now),
        },
        sessionState: (id) => this.sessionState(id),
        submissions: this.deps.submissions,
        evidence: new EvidenceIntake({
          recorder: this.deps.recorder,
          events: this.deps.events,
          students: this.deps.students,
          screenshots: new ScreenshotStore(this.deps.dataDir),
          changed: (id) => this.deps.hub.changed(id),
          now: this.now,
        }),
        examId: () => (this.active?.examId === examId ? examId : null),
        ...(this.deps.thumbs ? { thumbs: this.deps.thumbs } : {}),
        ...(this.deps.liveViews ? { liveViews: this.deps.liveViews } : {}),
        messages: this.messages,
        now: this.now,
        ...this.deps.socketTimings,
      },
    });
    try {
      await app.listen({
        host: this.deps.host ?? '0.0.0.0',
        port: this.deps.port ?? this.deps.settings?.().server.studentPort ?? STUDENT_API_PORT,
      });
    } catch (e) {
      await app.close();
      if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') {
        throw new HostingError(409, 'port_in_use', 'The student port is already in use');
      }
      throw e;
    }
    const address = app.server.address();
    const port = typeof address === 'object' && address ? address.port : STUDENT_API_PORT;
    let stopAdvertising = () => {};
    try {
      const exam = this.deps.exams.get(examId);
      stopAdvertising = (this.deps.advertise ?? advertiseOverMdns)({
        title: exam?.title ?? '',
        port,
        fingerprint: cert.fingerprint,
      });
    } catch {
      // Discovery is best effort: students can still join by manual IP.
    }
    this.active = { examId, pin, fpCode: cert.fpCode, app, port, stopAdvertising };
    this.deps.onActive?.(true);
    return this.active;
  }

  private describe(active: Active): HostingInfo {
    const addresses = (this.deps.addresses ?? lanAddresses)();
    const exam = this.deps.exams.get(active.examId);
    return {
      pin: active.pin,
      addresses,
      port: active.port,
      fpCode: active.fpCode,
      terminal: this.terminal.state(active.examId),
      terminalPendingMinutes: this.terminal.pendingMinutes(active.examId),
      pasteAllowed: exam?.pasteAllowed ?? false,
      fullscreen: exam?.fullscreen ?? true,
      ...this.globalActions.timing(active.examId),
    };
  }

  private audit(examId: string, action: string, payload: Record<string, unknown>): void {
    this.deps.actions.insert({ examId, examStudentId: null, action, payload, ts: this.now() });
  }
}
