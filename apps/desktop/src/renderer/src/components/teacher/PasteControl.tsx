import { useEffect, useState } from 'react';
import { ClipboardIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { ExamApi } from '@/api/examApi';
import { ToggleField } from '../common/ToggleField';

interface Props {
  examId: string;
  api: ExamApi;
  /** From `GET /exams/:id/hosting`. */
  initial: boolean;
}

/**
 * The copy-paste switch for every student, live: on, students may paste text copied outside the
 * exam (nothing is blocked or logged); off, only text copied inside the exam can be pasted.
 */
export function PasteControl({ examId, api, initial }: Props) {
  const [allowed, setAllowed] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setAllowed(initial), [initial]);

  const set = async (next: boolean) => {
    setBusy(true);
    setError(null);
    try {
      setAllowed((await api.setPasteAllowed(examId, next)).pasteAllowed);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Copy-paste" className="flex flex-col gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <ClipboardIcon className="size-4 text-muted-foreground" aria-hidden />
          Copy-paste
        </h3>
        <Badge role="status" variant={allowed ? 'success' : 'neutral'}>
          {allowed ? 'Allowed for everyone' : 'Only inside the exam'}
        </Badge>
      </div>
      <ToggleField
        checked={allowed}
        onCheckedChange={(next) => void set(next)}
        disabled={busy}
        label="Allow pasting from outside the exam"
        description="Off: students paste only what they copied inside the exam; other pastes are blocked and logged."
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
