import {
  RECOVERY_QUESTION_COUNT,
  RECOVERY_QUESTIONS,
  RecoveryAnswersSchema,
  type RecoveryAnswers,
  type RecoveryQuestionId,
} from '@examguard/shared';

/** The three question + answer rows of a recovery form, while being typed. */
export type RecoveryDraft = { questionId: RecoveryQuestionId; answer: string }[];

export function emptyRecoveryDraft(ids?: RecoveryQuestionId[]): RecoveryDraft {
  const chosen = ids ?? RECOVERY_QUESTIONS.slice(0, RECOVERY_QUESTION_COUNT).map((q) => q.id);
  return chosen.map((questionId) => ({ questionId, answer: '' }));
}

/** The answers ready to send, or null while a row is unanswered. */
export function completeRecovery(draft: RecoveryDraft): RecoveryAnswers | null {
  const parsed = RecoveryAnswersSchema.safeParse(draft);
  return parsed.success ? parsed.data : null;
}

export function questionText(id: RecoveryQuestionId): string {
  return RECOVERY_QUESTIONS.find((q) => q.id === id)?.text ?? id;
}
