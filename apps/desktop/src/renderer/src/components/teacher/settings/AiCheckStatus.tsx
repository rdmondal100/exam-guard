import { CircleAlertIcon, CircleCheckIcon } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import type { AiCheckState } from '@/hooks/useAiCheck';
import { Spinner } from '../../common/Spinner';

/** What the AI connection test says (M69). */
export function AiCheckStatus({ state }: { state: AiCheckState }) {
  if (!state) return null;
  if (state.running) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner />
        Testing the connection… a local model can take a minute to load.
      </p>
    );
  }
  const { result } = state;
  return result.ok ? (
    <Alert variant="success" role="status">
      <CircleCheckIcon />
      <AlertDescription>
        The AI answered in {(result.ms / 1000).toFixed(1)} s. It is ready for grading.
      </AlertDescription>
    </Alert>
  ) : (
    <Alert variant="destructive">
      <CircleAlertIcon />
      <AlertDescription>Not working: {result.message}.</AlertDescription>
    </Alert>
  );
}
