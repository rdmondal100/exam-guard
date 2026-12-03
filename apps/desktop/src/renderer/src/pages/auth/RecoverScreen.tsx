import { useEffect, useState, type FormEvent } from 'react';
import { CircleAlertIcon } from 'lucide-react';
import { MIN_PASSWORD_LENGTH } from '@examguard/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { CenteredScreen } from '@/components/common/CenteredScreen';
import { FormField } from '@/components/common/FormField';
import { Spinner } from '@/components/common/Spinner';
import { RecoveryQuestionsFields } from '@/components/teacher/RecoveryQuestionsFields';
import { TeacherApiError, type AuthApi } from '@/api/teacherApi';
import { completeRecovery, emptyRecoveryDraft, type RecoveryDraft } from '@/lib/recoveryDraft';

interface Props {
  api: AuthApi;
  onDone: () => void;
  onBack: () => void;
}

/** "Forgot password?" (M68): answer the recovery questions and choose a new password. */
export function RecoverScreen({ api, onDone, onBack }: Props) {
  /** undefined while loading; null when the teacher never set questions. */
  const [draft, setDraft] = useState<RecoveryDraft | null>();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.recoveryQuestions().then(
      ({ questionIds }) => setDraft(questionIds && emptyRecoveryDraft(questionIds)),
      (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
    );
  }, [api]);

  const answers = draft ? completeRecovery(draft) : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!answers) return;
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.recover(answers, password);
      onDone();
    } catch (err) {
      const wait = err instanceof TeacherApiError ? err.retryAfterSec : undefined;
      const message = err instanceof Error ? err.message : String(err);
      setError(wait ? `${message} (try again in ${wait} s)` : message);
      setBusy(false);
    }
  };

  return (
    <CenteredScreen>
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Reset your password</CardTitle>
          <CardDescription>
            {draft === null
              ? 'No recovery questions were set up, so the password cannot be reset.'
              : 'Answer your recovery questions. Capital letters and extra spaces do not matter.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={submit}>
            {draft && (
              <>
                <RecoveryQuestionsFields value={draft} onChange={setDraft} fixed />
                <FormField
                  label="New password"
                  hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
                >
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </FormField>
                <FormField label="Confirm new password">
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                  />
                </FormField>
              </>
            )}
            {error && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            {draft && (
              <Button type="submit" disabled={busy || !answers || password === ''}>
                {busy && <Spinner />}
                Reset password
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={onBack}>
              Back to login
            </Button>
          </form>
        </CardContent>
      </Card>
    </CenteredScreen>
  );
}
