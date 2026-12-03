import type { RecoveryQuestionId } from '@examguard/shared';
import type { Db } from '../connectDb.js';

/** M68: the chosen question ids and the hash of their answers. */
export interface StoredRecovery {
  questionIds: RecoveryQuestionId[];
  hash: string;
}

/** The single teacher account (`teacher.id = 1`). */
export class TeacherRepo {
  constructor(private readonly db: Db) {}

  exists(): boolean {
    return this.db.prepare('SELECT 1 FROM teacher WHERE id = 1').get() !== undefined;
  }

  getPasswordHash(): string | undefined {
    const row = this.db.prepare('SELECT password_hash FROM teacher WHERE id = 1').get() as
      { password_hash: string } | undefined;
    return row?.password_hash;
  }

  /** M43: a new password. */
  setPasswordHash(passwordHash: string, now: number): void {
    this.db
      .prepare('UPDATE teacher SET password_hash = ?, updated_at = ? WHERE id = 1')
      .run(passwordHash, now);
  }

  /** Throws if the teacher already exists. */
  create(passwordHash: string, now: number, recovery?: StoredRecovery): void {
    this.db
      .prepare(
        `INSERT INTO teacher
           (id, password_hash, recovery_questions, recovery_hash, created_at, updated_at)
           VALUES (1, ?, ?, ?, ?, ?)`,
      )
      .run(
        passwordHash,
        recovery ? JSON.stringify(recovery.questionIds) : null,
        recovery?.hash ?? null,
        now,
        now,
      );
  }

  getRecovery(): StoredRecovery | undefined {
    const row = this.db
      .prepare('SELECT recovery_questions, recovery_hash FROM teacher WHERE id = 1')
      .get() as { recovery_questions: string | null; recovery_hash: string | null } | undefined;
    if (!row?.recovery_questions || !row.recovery_hash) return undefined;
    return {
      questionIds: JSON.parse(row.recovery_questions) as RecoveryQuestionId[],
      hash: row.recovery_hash,
    };
  }

  setRecovery(recovery: StoredRecovery, now: number): void {
    this.db
      .prepare(
        'UPDATE teacher SET recovery_questions = ?, recovery_hash = ?, updated_at = ? WHERE id = 1',
      )
      .run(JSON.stringify(recovery.questionIds), recovery.hash, now);
  }
}
