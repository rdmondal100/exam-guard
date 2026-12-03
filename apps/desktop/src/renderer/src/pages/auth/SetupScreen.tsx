import { useState, type FormEvent } from 'react';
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
import type { AuthApi } from '@/api/teacherApi';
import { completeRecovery, emptyRecoveryDraft } from '@/lib/recoveryDraft';

interface Props {
  api: AuthApi;
  onDone: () => void;
}

/** First run: choose the teacher password and the questions that can reset it (M68). */
export function SetupScreen({ api, onDone }: Props) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [draft, setDraft] = useState(() => emptyRecoveryDraft());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    const recovery = completeRecovery(draft);
    if (!recovery) {
      setError('Answer all three recovery questions (at least 2 characters each).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.setup(password, recovery);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <CenteredScreen>
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Set a teacher password</CardTitle>
          <CardDescription>
            You will enter this every time you open ExamGuard. If you forget it, the three questions
            below reset it, so pick answers your students can&apos;t guess.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={submit}>
            <FormField label="Password" hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}>
              <Input
                type="password"
                autoFocus
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </FormField>
            <FormField label="Confirm password">
              <Input
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </FormField>
            <RecoveryQuestionsFields value={draft} onChange={setDraft} />
            {error && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />}
              Set password
            </Button>
          </form>
        </CardContent>
      </Card>
    </CenteredScreen>
  );
}
