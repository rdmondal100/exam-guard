import { z } from 'zod';

export const MAX_EXAM_TITLE_LENGTH = 200;
export const MIN_EXAM_DURATION_MIN = 1;
export const MAX_EXAM_DURATION_MIN = 600;

export const ExamStateSchema = z.enum([
  'draft',
  'ready',
  'hosting',
  'running',
  'ended',
  'grading',
  'in_review',
  'finalized',
]);
export type ExamState = z.infer<typeof ExamStateSchema>;

/** Per-exam monitoring settings (`exams.monitoring_json`). Times are seconds. */
export const MonitoringSettingsSchema = z.object({
  screenshotOnSwitch: z.boolean(),
  screenshotOnTitleChange: z.boolean(),
  screenshotIntervalSec: z.number().int().min(5).max(300),
  minScreenshotGapSec: z.number().int().min(1).max(60),
  highSeverityApps: z.array(z.string().trim().min(1).max(100)).max(100),
  graceSec: z.number().int().min(0).max(600),
});
export type MonitoringSettings = z.infer<typeof MonitoringSettingsSchema>;

export const ExamSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  state: ExamStateSchema,
  durationMin: z.number().int().positive(),
  classListId: z.string().nullable(),
  classListName: z.string().nullable(),
  monitoring: MonitoringSettingsSchema,
  /** Whether students get the Files panel (their project folder). */
  filesEnabled: z.boolean(),
  /** Students may paste text copied outside the exam (not blocked or logged). */
  pasteAllowed: z.boolean(),
  /** The student window is fullscreen while working (M67); off = a normal, minimizable window. */
  fullscreen: z.boolean(),
  /** A practice exam (M53): hosted like a real one, but nothing is monitored, recorded or graded. */
  practice: z.boolean(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type ExamSummary = z.infer<typeof ExamSummarySchema>;

const TitleSchema = z.string().trim().min(1).max(MAX_EXAM_TITLE_LENGTH);
const DurationSchema = z.number().int().min(MIN_EXAM_DURATION_MIN).max(MAX_EXAM_DURATION_MIN);

/** `POST /exams`. Monitoring defaults are filled in by the server when absent. */
export const ExamCreateBodySchema = z.object({
  title: TitleSchema,
  durationMin: DurationSchema,
  classListId: z.string().nullable().optional(),
  monitoring: MonitoringSettingsSchema.optional(),
  filesEnabled: z.boolean().optional(),
  pasteAllowed: z.boolean().optional(),
  fullscreen: z.boolean().optional(),
  practice: z.boolean().optional(),
});
export type ExamCreateBody = z.infer<typeof ExamCreateBodySchema>;

/** `PATCH /exams/:id`. Every field is optional. */
export const ExamUpdateBodySchema = z.object({
  title: TitleSchema.optional(),
  durationMin: DurationSchema.optional(),
  classListId: z.string().nullable().optional(),
  monitoring: MonitoringSettingsSchema.optional(),
  filesEnabled: z.boolean().optional(),
  pasteAllowed: z.boolean().optional(),
  fullscreen: z.boolean().optional(),
  practice: z.boolean().optional(),
});
export type ExamUpdateBody = z.infer<typeof ExamUpdateBodySchema>;

export const ExamsSchema = z.array(ExamSummarySchema);

/**
 * Programs (exe names) and websites (host names) whose focus or launch is high severity by default
 * (requirements §8.6: browsers, messaging, remote access, AI apps and sites). A site entry matches
 * the site and its subdomains, so a teacher who takes the browsers off the list still sees an AI
 * chat site as high. The teacher edits the list per exam (M31).
 */
export const DEFAULT_HIGH_SEVERITY_APPS: readonly string[] = [
  'chrome.exe',
  'msedge.exe',
  'firefox.exe',
  'brave.exe',
  'opera.exe',
  'vivaldi.exe',
  'iexplore.exe',
  'WhatsApp.exe',
  'WhatsApp.Root.exe',
  'Telegram.exe',
  'Discord.exe',
  'Messenger.exe',
  'Signal.exe',
  'Slack.exe',
  'ms-teams.exe',
  'Teams.exe',
  'ChatGPT.exe',
  'AnyDesk.exe',
  'TeamViewer.exe',
  'mstsc.exe',
  'chatgpt.com',
  'openai.com',
  'gemini.google.com',
  'claude.ai',
  'copilot.microsoft.com',
  'perplexity.ai',
  'deepseek.com',
  'web.whatsapp.com',
];

/** Screenshot policy from requirements §8.5 and the 60 s grace period from §8.4. */
export const DEFAULT_MONITORING: MonitoringSettings = {
  screenshotOnSwitch: true,
  screenshotOnTitleChange: true,
  screenshotIntervalSec: 20,
  minScreenshotGapSec: 5,
  highSeverityApps: [...DEFAULT_HIGH_SEVERITY_APPS],
  graceSec: 60,
};
