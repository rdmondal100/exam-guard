import { useEffect, useState } from 'react';
import type { SettingsApi } from '@/api/settingsApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { completeRecovery, emptyRecoveryDraft } from '@/lib/recoveryDraft';
import { FormField } from '../../common/FormField';
import { RecoveryQuestionsFields } from '../RecoveryQuestionsFields';
import { SettingsCard } from './SettingsCard';
import { useAction } from './useAction';

/** Set or replace the questions that reset a forgotten password (M68). */
export function RecoverySection({ api }: { api: SettingsApi }) {
  const [isSet, setIsSet] = useState<boolean>();
  const [draft, setDraft] = useState(() => emptyRecoveryDraft());
  const [current, setCurrent] = useState('');
  const { busy, error, run, setError } = useAction();
  const recovery = completeRecovery(draft);

  useEffect(() => {
    api.recoveryQuestions().then(
      ({ questionIds }) => {
        setIsSet(questionIds !== null);
        if (questionIds) setDraft(emptyRecoveryDraft(questionIds));
      },
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, [api, setError]);

  return (
    <SettingsCard
      title="Password recovery"
      description={
        isSet === false
          ? 'Not set up: a forgotten password cannot be reset until you save three questions.'
          : 'Three questions that reset a forgotten password. Saving replaces the old answers.'
      }
      error={error}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!recovery) return;
          void run(async () => {
            await api.setRecovery(current, recovery);
            setCurrent('');
            setDraft(emptyRecoveryDraft(recovery.map((r) => r.questionId)));
            setIsSet(true);
            return 'Recovery questions saved.';
          });
        }}
      >
        <RecoveryQuestionsFields value={draft} onChange={setDraft} />
        <FormField label="Current password" className="max-w-sm">
          <Input
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </FormField>
        <Button type="submit" className="self-start" disabled={busy || !recovery || current === ''}>
          Save questions
        </Button>
      </form>
    </SettingsCard>
  );
}
