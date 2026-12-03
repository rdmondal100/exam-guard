import {
  AuthOkSchema,
  AiTestResultSchema,
  AuthRecoveryStatusSchema,
  BackupResultSchema,
  CertInfoSchema,
  RetentionPurgeResultSchema,
  TeacherSettingsSchema,
  type AiTestResult,
  type AuthRecoveryStatus,
  type BackupResult,
  type CertInfo,
  type RecoveryAnswers,
  type RetentionPurgeResult,
  type ServerConnection,
  type SettingsPatch,
  type TeacherSettings,
} from '@examguard/shared';
import { call, type FetchFn } from './teacherApi';

/** The Settings screen (M43). The AI key goes through preload instead (`window.examguard`). */
export interface SettingsApi {
  get(): Promise<TeacherSettings>;
  /** Rejects `invalid_body` with `details.problems`. */
  update(patch: SettingsPatch): Promise<TeacherSettings>;
  /** Rejects `bad_password`, `rate_limited` or `invalid_body` (new password too short). */
  changePassword(currentPassword: string, newPassword: string): Promise<void>;
  /** M69: tries these AI settings with the saved key, without saving them. */
  testAi(ai: TeacherSettings['ai']): Promise<AiTestResult>;
  recoveryQuestions(): Promise<AuthRecoveryStatus>;
  /** M68: rejects `bad_password`, `rate_limited` or `invalid_body`. */
  setRecovery(currentPassword: string, recovery: RecoveryAnswers): Promise<void>;
  backup(): Promise<BackupResult>;
  cert(): Promise<CertInfo>;
  /** Rejects `hosting_active` while an exam is hosted or running. */
  regenerateCert(): Promise<CertInfo>;
  /** Applies screenshot retention now (M44). */
  purgeScreenshots(): Promise<RetentionPurgeResult>;
}

export function createSettingsApi(
  connection: ServerConnection,
  fetchFn: FetchFn = fetch,
): SettingsApi {
  return {
    get: () => call(connection, fetchFn, '/settings', TeacherSettingsSchema),
    update: (patch) =>
      call(connection, fetchFn, '/settings', TeacherSettingsSchema, patch, 'PATCH'),
    changePassword: async (currentPassword, newPassword) => {
      await call(connection, fetchFn, '/auth/change', AuthOkSchema, {
        currentPassword,
        newPassword,
      });
    },
    testAi: (ai) => call(connection, fetchFn, '/settings/ai/test', AiTestResultSchema, ai),
    recoveryQuestions: () => call(connection, fetchFn, '/auth/recovery', AuthRecoveryStatusSchema),
    setRecovery: async (currentPassword, recovery) => {
      await call(connection, fetchFn, '/auth/recovery', AuthOkSchema, {
        currentPassword,
        recovery,
      });
    },
    backup: () => call(connection, fetchFn, '/settings/backup', BackupResultSchema, {}),
    cert: () => call(connection, fetchFn, '/settings/cert', CertInfoSchema),
    regenerateCert: () =>
      call(connection, fetchFn, '/settings/regenerate-cert', CertInfoSchema, {}),
    purgeScreenshots: () =>
      call(connection, fetchFn, '/settings/retention/purge', RetentionPurgeResultSchema, {}),
  };
}
