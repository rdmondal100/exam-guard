import { useEffect, useState } from 'react';
import { MonitorIcon } from 'lucide-react';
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
 * The fullscreen switch for every student, live (M67): on, the exam window is fullscreen; off, it
 * is a normal window students can minimize and resize. Either way it cannot be closed and app
 * switches are logged.
 */
export function FullscreenControl({ examId, api, initial }: Props) {
  const [required, setRequired] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setRequired(initial), [initial]);

  const set = async (next: boolean) => {
    setBusy(true);
    setError(null);
    try {
      setRequired((await api.setFullscreen(examId, next)).fullscreen);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Exam window" className="flex flex-col gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <MonitorIcon className="size-4 text-muted-foreground" aria-hidden />
          Exam window
        </h3>
        <Badge role="status" variant={required ? 'success' : 'neutral'}>
          {required ? 'Fullscreen for everyone' : 'Normal window'}
        </Badge>
      </div>
      <ToggleField
        checked={required}
        onCheckedChange={(next) => void set(next)}
        disabled={busy}
        label="Fullscreen exam window"
        description="Off: students can minimize and resize the exam window. It still cannot be closed, and switching apps is logged."
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
