import { z } from 'zod';
import { StudentStateSchema } from './join.js';

/** Longest "on for N minutes" window the teacher can set. */
export const MAX_TERMINAL_MINUTES = 600;

/**
 * Whether the exam terminal may be open. `until` is server time (ms); `null` = no end (or, before
 * Start, an "N minutes" window that has not begun counting yet).
 */
export const TerminalStateSchema = z.object({
  enabled: z.boolean(),
  until: z.number().nullable(),
});
export type TerminalState = z.infer<typeof TerminalStateSchema>;

export const TerminalActionSchema = z.object({
  type: z.literal('terminal'),
  enabled: z.boolean(),
  /** Only with `enabled: true`. Counted from Start, or from now if the exam is running. */
  minutes: z.number().int().min(1).max(MAX_TERMINAL_MINUTES).optional(),
});
export type TerminalAction = z.infer<typeof TerminalActionSchema>;

/** Longest teacher message or warning, in characters. */
export const MAX_TEACHER_MESSAGE = 500;
/** Most minutes one extension adds. */
export const MAX_EXTENSION_MINUTES = 600;

const MessageTextSchema = z.string().trim().min(1).max(MAX_TEACHER_MESSAGE);
const ExtensionMinutesSchema = z.number().int().min(1).max(MAX_EXTENSION_MINUTES);

/** Extra time for everyone (M36): added to the exam's shared end; personal extensions stay. */
export const ExtendAllActionSchema = z.object({
  type: z.literal('extend_all'),
  minutes: ExtensionMinutesSchema,
});
export type ExtendAllAction = z.infer<typeof ExtendAllActionSchema>;

/** A message or warning popup for every joined student (M36). */
export const BroadcastActionSchema = z.object({
  type: z.literal('broadcast'),
  kind: z.enum(['info', 'warning']),
  text: MessageTextSchema,
});
export type BroadcastAction = z.infer<typeof BroadcastActionSchema>;

/**
 * Pause or resume a running exam for everyone (M58). While paused the student apps cover the exam
 * and the clock stops: on resume every deadline moves by the time spent paused.
 */
export const PauseActionSchema = z.object({ type: z.enum(['pause', 'resume']) });
export type PauseAction = z.infer<typeof PauseActionSchema>;

/** Allow or block, for every student at once, pasting text copied outside the exam. */
export const PasteActionSchema = z.object({ type: z.literal('paste'), allowed: z.boolean() });
export type PasteAction = z.infer<typeof PasteActionSchema>;

/** Reply to `paste`. */
export const PasteResultSchema = z.object({
  ok: z.literal(true),
  pasteAllowed: z.boolean(),
  /** Connected students it went to (the rest get it when they reconnect). */
  delivered: z.number().int().nonnegative(),
});
export type PasteResult = z.infer<typeof PasteResultSchema>;

/**
 * Require, for every student at once, the fullscreen exam window (M67). Off, the window is a
 * normal one the student can minimize and resize; it still cannot be closed.
 */
export const FullscreenActionSchema = z.object({
  type: z.literal('fullscreen'),
  required: z.boolean(),
});
export type FullscreenAction = z.infer<typeof FullscreenActionSchema>;

/** Reply to `fullscreen`. */
export const FullscreenResultSchema = z.object({
  ok: z.literal(true),
  fullscreen: z.boolean(),
  /** Connected students it went to (the rest get it when they reconnect). */
  delivered: z.number().int().nonnegative(),
});
export type FullscreenResult = z.infer<typeof FullscreenResultSchema>;

/** `POST /exams/:id/actions`: the exam-wide switches and the global actions (M36, M58). */
export const ExamActionSchema = z.discriminatedUnion('type', [
  TerminalActionSchema,
  ExtendAllActionSchema,
  BroadcastActionSchema,
  PasteActionSchema,
  FullscreenActionSchema,
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('resume') }),
]);
export type ExamAction = z.infer<typeof ExamActionSchema>;

/** Reply to `pause` and `resume`. */
export const PauseResultSchema = z.object({
  ok: z.literal(true),
  /** Server time the pause began, or `null` once running again. */
  pausedAt: z.number().nullable(),
  /** The exam's shared end without the pause still going on (it moves on resume). */
  deadline: z.number().nullable(),
});
export type PauseResult = z.infer<typeof PauseResultSchema>;

/** Reply to `extend_all`. */
export const ExtendAllResultSchema = z.object({
  ok: z.literal(true),
  /** The exam's shared end (server time) without personal extensions; `null` before Start. */
  deadline: z.number().nullable(),
  /** All the extra time everyone got so far, minutes. */
  extensionMin: z.number().int().nonnegative(),
});
export type ExtendAllResult = z.infer<typeof ExtendAllResultSchema>;

/** Reply to `broadcast`. */
export const BroadcastResultSchema = z.object({
  ok: z.literal(true),
  /** Joined students it went to. */
  sent: z.number().int().nonnegative(),
  /** Of those, the ones whose app was connected (the rest get it when they reconnect). */
  delivered: z.number().int().nonnegative(),
});
export type BroadcastResult = z.infer<typeof BroadcastResultSchema>;

/** Why a student is locked: only the teacher locks a student (M35). */
export const LockReasonSchema = z.enum(['teacher']);
export type LockReason = z.infer<typeof LockReasonSchema>;

/**
 * `POST /exams/:id/students/:sid/actions` (M35). `message` is a popup (`kind: 'warning'` is logged
 * as `warn`); `end` makes the student's answers final (`ended_by_teacher`); `reset_session` signs
 * the student out so they can join again from another PC.
 */
export const StudentActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('message'),
    kind: z.enum(['info', 'warning']),
    text: MessageTextSchema,
  }),
  z.object({ type: z.literal('lock') }),
  z.object({ type: z.literal('unlock') }),
  z.object({ type: z.literal('extend'), minutes: ExtensionMinutesSchema }),
  z.object({ type: z.literal('end') }),
  z.object({ type: z.literal('reset_session') }),
]);
export type StudentAction = z.infer<typeof StudentActionSchema>;

/** Reply to a student action: the student afterwards. */
export const StudentActionResultSchema = z.object({
  ok: z.literal(true),
  studentState: StudentStateSchema,
  /** The student's deadline (server time), or `null` before the start. */
  deadline: z.number().nullable(),
  /** The student's app was connected and got it at once (otherwise it waits for their next connection). */
  delivered: z.boolean(),
});
export type StudentActionResult = z.infer<typeof StudentActionResultSchema>;

/** Reply to a `terminal` action: the state students now get. */
export const TerminalActionResultSchema = z.object({
  ok: z.literal(true),
  terminal: TerminalStateSchema,
  /** The "N minutes" window that starts counting at Start, if any. */
  pendingMinutes: z.number().int().nullable(),
});
export type TerminalActionResult = z.infer<typeof TerminalActionResultSchema>;

export const TerminalLogEventSchema = z.object({
  id: z.number().int(),
  type: z.string(),
  serverTs: z.number(),
  clientTs: z.number().nullable(),
  details: z.record(z.string(), z.unknown()),
});
export type TerminalLogEvent = z.infer<typeof TerminalLogEventSchema>;

/** `GET /exams/:id/students/:sid/terminal`: terminal events and the stored transcript. */
export const TerminalLogResponseSchema = z.object({
  events: z.array(TerminalLogEventSchema),
  /** Terminal output as the student saw it (ANSI codes kept). */
  transcript: z.string(),
  truncated: z.boolean(),
});
export type TerminalLogResponse = z.infer<typeof TerminalLogResponseSchema>;
