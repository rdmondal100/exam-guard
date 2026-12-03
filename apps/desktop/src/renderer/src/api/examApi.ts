import {
  AuditResponseSchema,
  AuthOkSchema,
  BroadcastResultSchema,
  ExtendAllResultSchema,
  EventsResponseSchema,
  TEACHER_TOKEN_HEADER,
  ExamsSchema,
  ExamSummarySchema,
  HostingInfoSchema,
  FullscreenResultSchema,
  PasteResultSchema,
  PauseResultSchema,
  StartResultSchema,
  TerminalActionResultSchema,
  TerminalLogResponseSchema,
  StudentAnswersResponseSchema,
  ThumbStatsSchema,
  StudentActionResultSchema,
  type AuditEntry,
  type BroadcastAction,
  type BroadcastResult,
  type ExtendAllResult,
  type EventRow,
  type ExamCreateBody,
  type ExamSummary,
  type ExamUpdateBody,
  type HostingInfo,
  type FullscreenResult,
  type PasteResult,
  type PauseResult,
  type ServerConnection,
  type Severity,
  type StudentAction,
  type StudentActionResult,
  type StartResult,
  type TerminalActionResult,
  type TerminalLogResponse,
  type StudentAnswersResponse,
  type ThumbStats,
} from '@examguard/shared';
import { jpegDataUrl } from '../lib/eventsView';
import { apiError, call, TeacherApiError, type FetchFn } from './teacherApi';

export interface ExamApi {
  list(): Promise<ExamSummary[]>;
  create(body: ExamCreateBody): Promise<ExamSummary>;
  update(id: string, patch: ExamUpdateBody): Promise<ExamSummary>;
  duplicate(id: string): Promise<ExamSummary>;
  remove(id: string): Promise<void>;
  /** Rejects with a TeacherApiError `not_ready` whose details hold the problems. */
  markReady(id: string): Promise<ExamSummary>;
  backToDraft(id: string): Promise<ExamSummary>;
  /** Opens the student listener. Rejects `not_ready`, `already_hosting` or `port_in_use`. */
  host(id: string): Promise<HostingInfo>;
  stopHosting(id: string): Promise<void>;
  /** hosting → running. Rejects `invalid_state` or `not_found`. */
  start(id: string): Promise<StartResult>;
  /** running → ended, at any time. Rejects `invalid_state` or `not_found`. */
  end(id: string): Promise<void>;
  /** `null` when the exam is not being hosted. */
  hosting(id: string): Promise<HostingInfo | null>;
  /** The exam terminal switch, hosting or running only. `minutes` only when turning it on. */
  setTerminal(id: string, enabled: boolean, minutes?: number): Promise<TerminalActionResult>;
  /**
   * One student (M35): message or warning, lock, unlock, extend, end, reset session. Rejects
   * `invalid_state` when the action does not fit the student or exam, `not_found` for a stranger.
   */
  studentAction(id: string, studentId: string, action: StudentAction): Promise<StudentActionResult>;
  /** Extra time for everyone (M36); running exams only, otherwise `invalid_state`. */
  extendAll(id: string, minutes: number): Promise<ExtendAllResult>;
  /** A popup for every joined student (M36); hosting or running. */
  broadcast(id: string, message: Omit<BroadcastAction, 'type'>): Promise<BroadcastResult>;
  /** Pause or resume a running exam for everyone (M58); `invalid_state` when it is not running. */
  setPaused(id: string, paused: boolean): Promise<PauseResult>;
  /** The copy-paste switch for everyone (outside pastes allowed or blocked); hosting or running. */
  setPasteAllowed(id: string, allowed: boolean): Promise<PasteResult>;
  /** The fullscreen switch for everyone (M67): off = a normal, minimizable student window. */
  setFullscreen(id: string, required: boolean): Promise<FullscreenResult>;
  /** The teacher action log (M36), newest first, in any exam state. */
  auditLog(id: string): Promise<AuditEntry[]>;
  /** One student's terminal events and transcript, in any exam state. */
  terminalLog(id: string, studentId: string): Promise<TerminalLogResponse>;
  /** One student's answers: final once submitted, else the newest autosaves (M65). */
  studentAnswers(id: string, studentId: string): Promise<StudentAnswersResponse>;
  /** What the students' monitors saw, newest first. `after` is the id of the newest event already shown. */
  events(id: string, options?: EventsOptions): Promise<EventRow[]>;
  /** The picture of an event as a `data:` URL; rejects `not_found` when it has none. */
  screenshot(eventId: number): Promise<string>;
  /** The thumbnail relay's counters (M33). */
  thumbStats(): Promise<ThumbStats>;
}

export interface EventsOptions {
  studentId?: string;
  /** This severity and above (M31). */
  minSeverity?: Severity;
  after?: number;
  limit?: number;
}

export function createExamApi(connection: ServerConnection, fetchFn: FetchFn = fetch): ExamApi {
  const path = (id: string) => `/exams/${encodeURIComponent(id)}`;
  return {
    list: () => call(connection, fetchFn, '/exams', ExamsSchema),
    create: (body) => call(connection, fetchFn, '/exams', ExamSummarySchema, body),
    update: (id, patch) => call(connection, fetchFn, path(id), ExamSummarySchema, patch, 'PATCH'),
    duplicate: (id) => call(connection, fetchFn, `${path(id)}/duplicate`, ExamSummarySchema, {}),
    markReady: (id) => call(connection, fetchFn, `${path(id)}/ready`, ExamSummarySchema, {}),
    backToDraft: (id) => call(connection, fetchFn, `${path(id)}/unready`, ExamSummarySchema, {}),
    host: (id) => call(connection, fetchFn, `${path(id)}/host`, HostingInfoSchema, {}),
    start: (id) => call(connection, fetchFn, `${path(id)}/start`, StartResultSchema, {}),
    end: async (id) => {
      await call(connection, fetchFn, `${path(id)}/end`, AuthOkSchema, {});
    },
    stopHosting: async (id) => {
      await call(connection, fetchFn, `${path(id)}/stop-hosting`, AuthOkSchema, {});
    },
    hosting: async (id) => {
      try {
        return await call(connection, fetchFn, `${path(id)}/hosting`, HostingInfoSchema);
      } catch (e) {
        if (e instanceof TeacherApiError && e.code === 'not_hosting') return null;
        throw e;
      }
    },
    setTerminal: (id, enabled, minutes) =>
      call(connection, fetchFn, `${path(id)}/actions`, TerminalActionResultSchema, {
        type: 'terminal',
        enabled,
        ...(minutes === undefined ? {} : { minutes }),
      }),
    studentAction: (id, studentId, action) =>
      call(
        connection,
        fetchFn,
        `${path(id)}/students/${encodeURIComponent(studentId)}/actions`,
        StudentActionResultSchema,
        action,
      ),
    extendAll: (id, minutes) =>
      call(connection, fetchFn, `${path(id)}/actions`, ExtendAllResultSchema, {
        type: 'extend_all',
        minutes,
      }),
    broadcast: (id, message) =>
      call(connection, fetchFn, `${path(id)}/actions`, BroadcastResultSchema, {
        type: 'broadcast',
        ...message,
      }),
    setPaused: (id, paused) =>
      call(connection, fetchFn, `${path(id)}/actions`, PauseResultSchema, {
        type: paused ? 'pause' : 'resume',
      }),
    setPasteAllowed: (id, allowed) =>
      call(connection, fetchFn, `${path(id)}/actions`, PasteResultSchema, {
        type: 'paste',
        allowed,
      }),
    setFullscreen: (id, required) =>
      call(connection, fetchFn, `${path(id)}/actions`, FullscreenResultSchema, {
        type: 'fullscreen',
        required,
      }),
    auditLog: async (id) =>
      (await call(connection, fetchFn, `${path(id)}/actions`, AuditResponseSchema)).actions,
    terminalLog: (id, studentId) =>
      call(
        connection,
        fetchFn,
        `${path(id)}/students/${encodeURIComponent(studentId)}/terminal`,
        TerminalLogResponseSchema,
      ),
    studentAnswers: (id, studentId) =>
      call(
        connection,
        fetchFn,
        `${path(id)}/students/${encodeURIComponent(studentId)}/answers`,
        StudentAnswersResponseSchema,
      ),
    events: async (id, options = {}) => {
      // The monitor's evidence plus the app and server events the teacher must see (M25, M31).
      const query = new URLSearchParams({ view: 'monitoring' });
      if (options.studentId) query.set('studentId', options.studentId);
      if (options.minSeverity) query.set('minSeverity', options.minSeverity);
      if (options.after !== undefined) query.set('after', String(options.after));
      if (options.limit !== undefined) query.set('limit', String(options.limit));
      const response = await call(
        connection,
        fetchFn,
        `${path(id)}/events?${query.toString()}`,
        EventsResponseSchema,
      );
      return response.events;
    },
    thumbStats: () => call(connection, fetchFn, '/thumbs/stats', ThumbStatsSchema),
    screenshot: async (eventId) => {
      const res = await fetchFn(`${connection.baseUrl}/api/v1/screenshots/${eventId}`, {
        headers: { [TEACHER_TOKEN_HEADER]: connection.token },
      });
      if (!res.ok) throw apiError(res.status, await res.json().catch(() => null));
      return jpegDataUrl(await res.arrayBuffer());
    },
    remove: async (id) => {
      await call(connection, fetchFn, path(id), AuthOkSchema, undefined, 'DELETE');
    },
  };
}
