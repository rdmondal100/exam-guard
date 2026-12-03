import { z } from 'zod';

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 200;

const PasswordSchema = z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH);

/** M68: the preset questions that can reset a forgotten password. Ids are stored; never reuse one. */
export const RECOVERY_QUESTIONS = [
  { id: 'first_school', text: 'What was the name of your first school?' },
  { id: 'childhood_nickname', text: 'What was your childhood nickname?' },
  { id: 'first_pet', text: 'What was the name of your first pet?' },
  { id: 'birth_city', text: 'In which city or town were you born?' },
  { id: 'favourite_teacher', text: 'What was the name of your favourite teacher?' },
  { id: 'childhood_friend', text: 'What is the name of your best childhood friend?' },
  { id: 'first_phone', text: 'What was the model of your first phone?' },
  { id: 'first_job', text: 'Where did you have your first job?' },
] as const;

export const RECOVERY_QUESTION_COUNT = 3;
export const MIN_ANSWER_LENGTH = 2;
export const MAX_ANSWER_LENGTH = 100;

const RecoveryQuestionIdSchema = z.enum(RECOVERY_QUESTIONS.map((q) => q.id));
export type RecoveryQuestionId = z.infer<typeof RecoveryQuestionIdSchema>;

/** Three different questions, each with its answer. */
export const RecoveryAnswersSchema = z
  .array(
    z.object({
      questionId: RecoveryQuestionIdSchema,
      answer: z.string().trim().min(MIN_ANSWER_LENGTH).max(MAX_ANSWER_LENGTH),
    }),
  )
  .length(RECOVERY_QUESTION_COUNT)
  .refine((list) => new Set(list.map((a) => a.questionId)).size === list.length, {
    message: 'Choose different questions',
  });
export type RecoveryAnswers = z.infer<typeof RecoveryAnswersSchema>;

/** `GET /auth/recovery`: the teacher's questions, or null when none are set. */
export const AuthRecoveryStatusSchema = z.object({
  questionIds: z.array(RecoveryQuestionIdSchema).nullable(),
});
export type AuthRecoveryStatus = z.infer<typeof AuthRecoveryStatusSchema>;

/** `POST /auth/recovery` (logged in): set or replace the questions. */
export const AuthRecoverySetBodySchema = z.object({
  currentPassword: z.string().max(MAX_PASSWORD_LENGTH),
  recovery: RecoveryAnswersSchema,
});
export type AuthRecoverySetBody = z.infer<typeof AuthRecoverySetBodySchema>;

/** `POST /auth/recover`: the answers and a new password; logs in. */
export const AuthRecoverBodySchema = z.object({
  recovery: RecoveryAnswersSchema,
  newPassword: PasswordSchema,
});
export type AuthRecoverBody = z.infer<typeof AuthRecoverBodySchema>;

/** `POST /auth/setup`. The app always sends `recovery`; tools may leave it out. */
export const AuthSetupBodySchema = z.object({
  password: PasswordSchema,
  recovery: RecoveryAnswersSchema.optional(),
});
export type AuthSetupBody = z.infer<typeof AuthSetupBodySchema>;

/** `POST /auth/login`. No length rules, so a wrong short password is "wrong", not "invalid". */
export const AuthLoginBodySchema = z.object({ password: z.string().max(MAX_PASSWORD_LENGTH) });
export type AuthLoginBody = z.infer<typeof AuthLoginBodySchema>;

/** `POST /auth/change` (M43, logged in): the current password, then the new one. */
export const AuthChangeBodySchema = z.object({
  currentPassword: z.string().max(MAX_PASSWORD_LENGTH),
  newPassword: PasswordSchema,
});
export type AuthChangeBody = z.infer<typeof AuthChangeBodySchema>;

/** `GET /auth/status`: what the renderer needs to pick setup, login or home. */
export const AuthStatusSchema = z.object({
  setupRequired: z.boolean(),
  loggedIn: z.boolean(),
});
export type AuthStatus = z.infer<typeof AuthStatusSchema>;

export const AuthOkSchema = z.object({ ok: z.literal(true) });

/** Standard error envelope (docs/protocol.md). */
export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
