import type { Request, Response } from 'express';
import {
  AuthRecoverBodySchema,
  AuthRecoverySetBodySchema,
  MIN_ANSWER_LENGTH,
  MIN_PASSWORD_LENGTH,
} from '@examguard/shared';
import { hashRecovery, verifyRecovery } from '../services/auth/recovery.js';
import { ApiError } from '../utils/ApiError.js';
import { hashPassword, verifyPassword } from '../utils/passwordHash.js';
import { assertNotLocked, type AuthControllerDeps } from './auth.controller.js';

const ANSWERS_RULE = `Choose three different questions and answer each (at least ${MIN_ANSWER_LENGTH} characters)`;

/** M68: reset a forgotten password with the teacher's recovery questions. */
export function createRecoveryController({
  teacher,
  state,
  limiter,
  now = Date.now,
}: AuthControllerDeps) {
  return {
    questions(_req: Request, res: Response): void {
      res.json({ questionIds: teacher.getRecovery()?.questionIds ?? null });
    },

    /** Logged in; the current password again, so an unattended app can't be taken over. */
    async set(req: Request, res: Response): Promise<void> {
      const body = AuthRecoverySetBodySchema.safeParse(req.body);
      if (!body.success) throw new ApiError(400, 'invalid_body', ANSWERS_RULE);
      const hash = teacher.getPasswordHash();
      if (hash === undefined) throw new ApiError(409, 'setup_required', 'Set a password first');
      assertNotLocked(limiter);
      limiter.recordFailure();
      if (!(await verifyPassword(body.data.currentPassword, hash))) {
        throw new ApiError(401, 'bad_password', 'The current password is wrong');
      }
      limiter.recordSuccess();
      teacher.setRecovery(await hashRecovery(body.data.recovery), now());
      res.json({ ok: true });
    },

    /** Not logged in. Wrong answers count toward the same lockout as wrong passwords. */
    async recover(req: Request, res: Response): Promise<void> {
      const body = AuthRecoverBodySchema.safeParse(req.body);
      if (!body.success) {
        throw new ApiError(
          400,
          'invalid_body',
          `${ANSWERS_RULE}, and use a password of at least ${MIN_PASSWORD_LENGTH} characters`,
        );
      }
      const stored = teacher.getRecovery();
      if (!stored) {
        throw new ApiError(409, 'recovery_not_set', 'No recovery questions were set up');
      }
      assertNotLocked(limiter);
      limiter.recordFailure();
      if (!(await verifyRecovery(body.data.recovery, stored))) {
        const lockedFor = limiter.retryAfterSec();
        throw new ApiError(
          401,
          'bad_answers',
          'The answers are not correct',
          lockedFor > 0 ? { retryAfterSec: lockedFor } : undefined,
        );
      }
      limiter.recordSuccess();
      teacher.setPasswordHash(await hashPassword(body.data.newPassword), now());
      state.setLoggedIn(true);
      res.json({ ok: true });
    },
  };
}
