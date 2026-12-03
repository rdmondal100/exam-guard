import { useEffect, useState } from 'react';
import { KeyRoundIcon, TriangleAlertIcon } from 'lucide-react';
import type { AiKeyProvider, AiKeyStatus } from '@examguard/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useConfirm } from '@/hooks/useConfirm';
import { ErrorAlert } from '../../common/ErrorAlert';
import { FormField } from '../../common/FormField';
import { useAction } from './useAction';

function keyLabel(s: AiKeyStatus | null): string {
  if (!s) return '…';
  if (s.source === 'stored') return 'A key is saved (encrypted on this PC).';
  if (s.source === 'env') return 'No key saved; using the one from the shell (dev).';
  return 'No key is saved for this provider.';
}

interface Props {
  provider: AiKeyProvider;
  /** A key was saved or removed. */
  onChange: (saved: boolean) => void;
}

/**
 * One provider's API key (M43). The key goes straight to main, which encrypts it; it is never
 * shown again or sent back. Give it `key={provider}` so it starts fresh for each one.
 */
export function AiKeyForm({ provider, onChange }: Props) {
  const [value, setValue] = useState('');
  const [status, setStatus] = useState<AiKeyStatus | null>(null);
  const action = useAction();
  const confirm = useConfirm();

  useEffect(() => {
    window.examguard.aiKeyStatus(provider).then(setStatus, () => setStatus(null));
  }, [provider]);

  const save = () =>
    void action.run(async () => {
      setStatus(await window.examguard.setAiKey(provider, value.trim()));
      setValue('');
      onChange(true);
      return 'Key saved.';
    });

  const remove = async () => {
    const ok = await confirm({
      title: 'Remove the saved AI key from this PC?',
      confirmLabel: 'Remove key',
      destructive: true,
    });
    if (!ok) return;
    void action.run(async () => {
      setStatus(await window.examguard.clearAiKey(provider));
      onChange(false);
      return 'Key removed.';
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-center gap-2 text-sm">
        <KeyRoundIcon className="size-4 text-muted-foreground" aria-hidden />
        {keyLabel(status)}
      </p>
      {status && !status.encryptionAvailable && (
        <Alert variant="warning" role="status">
          <TriangleAlertIcon />
          <AlertDescription>
            Windows cannot encrypt data for this user, so a key cannot be saved here.
          </AlertDescription>
        </Alert>
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <FormField
          label={status?.source === 'stored' ? 'Replace the key' : 'API key'}
          className="min-w-64 flex-1"
        >
          <Input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </FormField>
        <Button type="submit" disabled={action.busy || value.trim().length < 10}>
          Save key
        </Button>
        {status?.source === 'stored' && (
          <Button
            type="button"
            variant="outline-destructive"
            disabled={action.busy}
            onClick={() => void remove()}
          >
            Remove key
          </Button>
        )}
      </form>
      {action.error && <ErrorAlert>{action.error}</ErrorAlert>}
    </div>
  );
}
