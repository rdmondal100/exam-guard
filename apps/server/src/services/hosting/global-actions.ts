import type {
  BroadcastAction,
  BroadcastResult,
  ExamState,
  ExtendAllAction,
  ExtendAllResult,
  FullscreenAction,
  FullscreenResult,
  PasteAction,
  PasteResult,
  PauseResult,
  SessionState,
} from '@examguard/shared';
import type { ExamRepo } from '../../db/repositories/exam.repo.js';
import type { ExamStudentRepo } from '../../db/repositories/examStudent.repo.js';
import type { TeacherActionRepo } from '../../db/repositories/teacherAction.repo.js';
import type { SessionHub } from '../../sockets/sessionHub.js';
import type { StudentDeadlines } from '../exams/student-deadlines.js';
import { HostingError } from './hosting-error.js';
import type { TeacherMessages } from './teacher-messages.js';
import type { TerminalSwitch } from './terminal-switch.js';

export interface GlobalActionsDeps {
  exams: Pick<
    ExamRepo,
    | 'get'
    | 'addGlobalExtension'
    | 'timing'
    | 'pause'
    | 'resume'
    | 'setPasteAllowed'
    | 'setFullscreen'
  >;
  students: Pick<ExamStudentRepo, 'working' | 'joinedIds'>;
  actions: Pick<TeacherActionRepo, 'insert'>;
  hub: Pick<SessionHub, 'sendTo' | 'isConnected'>;
  messages: Pick<TeacherMessages, 'send'>;
  deadlines: Pick<StudentDeadlines, 'forStudent'>;
  /** Moves the terminal's "N minutes" window by the pause on resume (M60). */
  terminal?: Pick<TerminalSwitch, 'shift' | 'disarm'>;
  now: () => number;
}

/**
 * The teacher's actions for the whole exam (M36, M58): extra time for everyone, a broadcast popup,
 * pause/resume and the copy-paste and fullscreen switches.
 * Ending the exam for everyone is `HostingManager.endExam`. Each is written to `teacher_actions`.
 */
export class GlobalActions {
  constructor(private readonly deps: GlobalActionsDeps) {}

  /** Running exams only: before Start the teacher changes the duration instead. */
  extendAll(examId: string, action: ExtendAllAction): ExtendAllResult {
    this.requireState(examId, ['running'], 'Extra time for everyone needs a running exam');
    const now = this.deps.now();
    this.deps.exams.addGlobalExtension(examId, action.minutes * 60, now);
    // Everyone still working gets their own new end (a personal extension stays on top).
    for (const s of this.deps.students.working(examId)) {
      const deadline = this.deps.deadlines.forStudent(examId, s.id);
      if (deadline !== null) this.deps.hub.sendTo(s.id, { t: 'state', state: { deadline } });
    }
    this.log(examId, 'extend_all', { minutes: action.minutes }, now);
    const { deadline, extensionMin } = this.timing(examId);
    return { ok: true, deadline, extensionMin };
  }

  /**
   * Pauses a running exam (M58): every working student's app covers the exam and its timer stops.
   * Answers saved before the pause still count. Pausing twice is harmless.
   */
  pause(examId: string): PauseResult {
    this.requireState(examId, ['running'], 'Only a running exam can be paused');
    const now = this.deps.now();
    if (this.deps.exams.pause(examId, now)) {
      this.deps.terminal?.disarm();
      for (const s of this.deps.students.working(examId)) {
        this.deps.hub.sendTo(s.id, { t: 'state', state: { pausedAt: now } });
      }
      this.log(examId, 'pause', {}, now);
    }
    return this.pauseResult(examId);
  }

  /** Ends the pause: every deadline moves by its length and the apps open the exam again. */
  resume(examId: string): PauseResult {
    this.requireState(examId, ['running'], 'Only a running exam can be resumed');
    const now = this.deps.now();
    const pausedAt = this.deps.exams.timing(examId)?.pausedAt ?? null;
    if (this.deps.exams.resume(examId, now)) {
      this.deps.terminal?.shift(examId, pausedAt === null ? 0 : Math.max(0, now - pausedAt));
      for (const s of this.deps.students.working(examId)) {
        const deadline = this.deps.deadlines.forStudent(examId, s.id);
        this.deps.hub.sendTo(s.id, { t: 'state', state: { pausedAt: null, deadline } });
      }
      const pausedSec = pausedAt === null ? 0 : Math.round((now - pausedAt) / 1000);
      this.log(examId, 'resume', { pausedSec }, now);
    }
    return this.pauseResult(examId);
  }

  /** A popup for every joined student, also those who already finished. */
  broadcast(examId: string, action: BroadcastAction): BroadcastResult {
    this.requireState(examId, ['hosting', 'running'], 'Messages need a hosted or running exam');
    const ids = this.deps.students.joinedIds(examId);
    let delivered = 0;
    for (const id of ids) {
      if (this.deps.messages.send(id, action.kind, action.text)) delivered += 1;
    }
    this.log(
      examId,
      'broadcast',
      { kind: action.kind, text: action.text, sent: ids.length },
      this.deps.now(),
    );
    return { ok: true, sent: ids.length, delivered };
  }

  /**
   * The copy-paste switch for everyone: while on, the student apps let text copied outside the
   * exam be pasted (not blocked or logged). Stored on the exam, so late joiners and reconnects get
   * it with their state.
   */
  paste(examId: string, action: PasteAction): PasteResult {
    this.requireState(examId, ['hosting', 'running'], 'Copy-paste needs a hosted or running exam');
    const now = this.deps.now();
    this.deps.exams.setPasteAllowed(examId, action.allowed, now);
    const delivered = this.pushToJoined(examId, { pasteAllowed: action.allowed });
    this.log(examId, 'paste', { allowed: action.allowed }, now);
    return { ok: true, pasteAllowed: action.allowed, delivered };
  }

  /**
   * The fullscreen switch for everyone (M67): off, the student exam window is a normal window that
   * can be minimized and resized (it still cannot be closed). Stored on the exam like `paste`.
   */
  fullscreen(examId: string, action: FullscreenAction): FullscreenResult {
    this.requireState(examId, ['hosting', 'running'], 'Fullscreen needs a hosted or running exam');
    const now = this.deps.now();
    this.deps.exams.setFullscreen(examId, action.required, now);
    const delivered = this.pushToJoined(examId, { fullscreen: action.required });
    this.log(examId, 'fullscreen', { required: action.required }, now);
    return { ok: true, fullscreen: action.required, delivered };
  }

  /**
   * The exam's shared end (no personal extension), the extra time for all in minutes, and when it
   * was paused (M58).
   */
  timing(examId: string): {
    deadline: number | null;
    extensionMin: number;
    pausedAt: number | null;
  } {
    const timing = this.deps.exams.timing(examId);
    return {
      deadline: this.deps.deadlines.forStudent(examId, null),
      extensionMin: Math.round((timing?.globalExtensionSec ?? 0) / 60),
      pausedAt: timing?.pausedAt ?? null,
    };
  }

  private pauseResult(examId: string): PauseResult {
    const { deadline, pausedAt } = this.timing(examId);
    return { ok: true, pausedAt, deadline };
  }

  /** A state change for every joined student; returns how many were connected. */
  private pushToJoined(examId: string, state: Partial<SessionState>): number {
    let delivered = 0;
    for (const id of this.deps.students.joinedIds(examId)) {
      this.deps.hub.sendTo(id, { t: 'state', state });
      if (this.deps.hub.isConnected(id)) delivered += 1;
    }
    return delivered;
  }

  private requireState(examId: string, allowed: ExamState[], message: string): void {
    const state = this.deps.exams.get(examId)?.state;
    if (!state) throw new HostingError(404, 'not_found', 'Exam not found');
    if (!allowed.includes(state)) throw new HostingError(409, 'invalid_state', message);
  }

  private log(examId: string, action: string, payload: Record<string, unknown>, ts: number): void {
    this.deps.actions.insert({ examId, examStudentId: null, action, payload, ts });
  }
}
