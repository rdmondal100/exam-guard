import type { RecoveryAnswers } from '@examguard/shared';
import type { StoredRecovery } from '../../db/repositories/teacher.repo.js';
import { hashPassword, verifyPassword } from '../../utils/passwordHash.js';

/** Capitals and extra spaces never make an answer wrong. */
function normalise(answer: string): string {
  return answer.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * All answers as one secret, so a failed try doesn't tell which one was wrong. Sorted by question
 * id, so the order they are sent in doesn't matter.
 */
function secretOf(answers: RecoveryAnswers): string {
  return JSON.stringify(answers.map((a) => [a.questionId, normalise(a.answer)]).sort());
}

export async function hashRecovery(answers: RecoveryAnswers): Promise<StoredRecovery> {
  return {
    questionIds: answers.map((a) => a.questionId),
    hash: await hashPassword(secretOf(answers)),
  };
}

export function verifyRecovery(answers: RecoveryAnswers, stored: StoredRecovery): Promise<boolean> {
  return verifyPassword(secretOf(answers), stored.hash);
}
