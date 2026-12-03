import { z } from 'zod';
import { RUN_LIMITS } from '../app/runner.js';
import {
  DEFAULT_MONITORING,
  MAX_EXAM_DURATION_MIN,
  MIN_EXAM_DURATION_MIN,
  MonitoringSettingsSchema,
} from './exams.js';
import { STUDENT_API_PORT } from './hosting.js';

/**
 * The run limits the teacher sets (M43): wall time and output. Snapshotted into the exam when
 * hosting starts, so a change reaches students at the next exam. Older snapshots may still hold
 * `memoryMb` and `processes`; they are ignored.
 */
export const RunLimitsSchema = z.object({
  timeMs: z
    .number()
    .int()
    .min(5_000)
    .max(60 * 60_000),
  outputBytes: z
    .number()
    .int()
    .min(4 * 1024)
    .max(4 * 1024 * 1024),
});
export type RunLimits = z.infer<typeof RunLimitsSchema>;

export const DEFAULT_RUN_LIMITS: RunLimits = {
  timeMs: RUN_LIMITS.timeMs,
  outputBytes: RUN_LIMITS.outputBytes,
};

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

/**
 * The graders the teacher can choose (M69). `openai` is OpenAI or any service with the same chat
 * API (set its base URL); `ollama` is a model served by Ollama, usually on the teacher PC.
 */
export const AiProviderSchema = z.enum(['gemini', 'openai', 'ollama']);
export type AiProvider = z.infer<typeof AiProviderSchema>;

export const DEFAULT_AI_MODELS: Record<AiProvider, string> = {
  gemini: DEFAULT_GEMINI_MODEL,
  openai: 'gpt-4o-mini',
  ollama: 'llama3.1',
};

/** Used when the base URL is left empty. Gemini goes through its SDK and has none. */
export const DEFAULT_AI_BASE_URLS: Record<Exclude<AiProvider, 'gemini'>, string> = {
  openai: 'https://api.openai.com/v1',
  ollama: 'http://127.0.0.1:11434',
};
export const DEFAULT_GRADING_CONCURRENCY = 4;
export const DEFAULT_EXAM_DURATION_MIN = 90;
export const MAX_RETENTION_DAYS = 3650;

/** Model names as the providers spell them (`models/gemini-2.5-pro`, `llama3.1:8b`). */
const ModelSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9._:/-]+$/, 'Letters, digits, dots, colons, dashes and slashes only');

/** Empty for the provider's usual address. */
const BaseUrlSchema = z
  .string()
  .trim()
  .max(300)
  .regex(/^(https?:\/\/[^\s?#]+)?$/, 'An address starting with http:// or https://')
  .default('');

/**
 * The teacher's settings (`settings` table, one row per section; docs/data-model.md). The AI key
 * is not here: main keeps it encrypted with `safeStorage` (`secrets.bin`).
 */
export const TeacherSettingsSchema = z.object({
  ai: z.object({ provider: AiProviderSchema, model: ModelSchema, baseUrl: BaseUrlSchema }),
  grading: z.object({ concurrency: z.number().int().min(1).max(16) }),
  defaults: z.object({
    durationMin: z.number().int().min(MIN_EXAM_DURATION_MIN).max(MAX_EXAM_DURATION_MIN),
    monitoring: MonitoringSettingsSchema,
  }),
  runLimits: RunLimitsSchema,
  /** The student listener's port (TCP); used at the next hosting start. */
  server: z.object({ studentPort: z.number().int().min(1024).max(65_535) }),
  /**
   * Screenshot retention (M44): pictures of exams that are not live, older than this many days,
   * are deleted at each server start and when the setting is saved. `null` keeps them until the
   * exam is deleted.
   */
  retention: z.object({
    screenshotDays: z.number().int().min(0).max(MAX_RETENTION_DAYS).nullable(),
  }),
});
export type TeacherSettings = z.infer<typeof TeacherSettingsSchema>;

export const DEFAULT_SETTINGS: TeacherSettings = {
  ai: { provider: 'gemini', model: DEFAULT_GEMINI_MODEL, baseUrl: '' },
  grading: { concurrency: DEFAULT_GRADING_CONCURRENCY },
  defaults: { durationMin: DEFAULT_EXAM_DURATION_MIN, monitoring: DEFAULT_MONITORING },
  runLimits: DEFAULT_RUN_LIMITS,
  server: { studentPort: STUDENT_API_PORT },
  retention: { screenshotDays: null },
};

/** `POST /settings/ai/test` (M69): the AI settings to try, saved or not. */
export const AiTestBodySchema = TeacherSettingsSchema.shape.ai;

/** Whether the provider answered one tiny request; `message` says why not. */
export const AiTestResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), ms: z.number().int().nonnegative() }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);
export type AiTestResult = z.infer<typeof AiTestResultSchema>;

/** `PATCH /settings`: any sections, each one whole. */
export const SettingsPatchSchema = TeacherSettingsSchema.partial();
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;

/** `POST /settings/backup` (M43): the folder name in `backups/`. */
export const BackupResultSchema = z.object({ backup: z.string() });
export type BackupResult = z.infer<typeof BackupResultSchema>;

/** `GET /settings/cert` and `POST /settings/regenerate-cert` (M43). */
export const CertInfoSchema = z.object({ fingerprint: z.string(), fpCode: z.string() });
export type CertInfo = z.infer<typeof CertInfoSchema>;

/** `POST /settings/retention/purge` (M44): how many screenshots were deleted. */
export const RetentionPurgeResultSchema = z.object({ removed: z.number().int().nonnegative() });
export type RetentionPurgeResult = z.infer<typeof RetentionPurgeResultSchema>;
