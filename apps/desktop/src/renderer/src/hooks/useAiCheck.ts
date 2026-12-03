import { useRef, useState } from 'react';
import type { AiTestResult, TeacherSettings } from '@examguard/shared';
import type { SettingsApi } from '@/api/settingsApi';

export type AiCheckState = { running: true } | { running: false; result: AiTestResult } | null;

/** The AI "Test connection" (M69). Only the newest try shows; `reset` drops it after an edit. */
export function useAiCheck(api: SettingsApi) {
  const [state, setState] = useState<AiCheckState>(null);
  const latest = useRef(0);

  const run = async (ai: TeacherSettings['ai']) => {
    const id = ++latest.current;
    setState({ running: true });
    const result = await api.testAi(ai).catch((e: unknown): AiTestResult => ({
      ok: false,
      message: e instanceof Error ? e.message : String(e),
    }));
    if (id === latest.current) setState({ running: false, result });
  };

  const reset = () => {
    latest.current += 1;
    setState(null);
  };

  return { state, run, reset };
}
