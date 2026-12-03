import { useState } from 'react';
import {
  DEFAULT_AI_BASE_URLS,
  DEFAULT_AI_MODELS,
  type AiProvider,
  type TeacherSettings,
} from '@examguard/shared';
import type { SettingsApi } from '@/api/settingsApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { useAiCheck } from '@/hooks/useAiCheck';
import { FormField } from '../../common/FormField';
import { OptionSelect } from '../../common/OptionSelect';
import { AiCheckStatus } from './AiCheckStatus';
import { AiKeyForm } from './AiKeyForm';
import { SettingsCard } from './SettingsCard';
import { useAction } from './useAction';

interface Props {
  api: SettingsApi;
  settings: TeacherSettings;
  onSaved: (settings: TeacherSettings) => void;
}

const PROVIDERS: { value: AiProvider; label: string }[] = [
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'openai', label: 'OpenAI or compatible' },
  { value: 'ollama', label: 'Ollama (local model)' },
];

const HINTS: Record<AiProvider, string> = {
  gemini: 'Needs an internet connection and a Gemini API key.',
  openai:
    'Leave the base URL empty for OpenAI. For another service with the same API (OpenRouter, Groq, LM Studio…), enter its address; its key goes in the same field.',
  ollama:
    'Start Ollama and pull the model first (ollama pull <model>). No key needed. Answers are graded one at a time and can take a minute or more each.',
};

/** AI grading (M43, M69): provider, model, address, how many answers at once, and the API key. */
export function AiSection({ api, settings, onSaved }: Props) {
  const [provider, setProvider] = useState(settings.ai.provider);
  const [model, setModel] = useState(settings.ai.model);
  const [baseUrl, setBaseUrl] = useState(settings.ai.baseUrl);
  const [concurrency, setConcurrency] = useState(String(settings.grading.concurrency));
  const save = useAction();
  const check = useAiCheck(api);
  /** What is in the form now, saved or not. */
  const form = { provider, model: model.trim(), baseUrl: baseUrl.trim() };

  /** Another provider starts from its saved values, else its defaults. */
  const choose = (next: AiProvider) => {
    const saved = settings.ai.provider === next ? settings.ai : undefined;
    setProvider(next);
    setModel(saved?.model ?? DEFAULT_AI_MODELS[next]);
    setBaseUrl(saved?.baseUrl ?? '');
    check.reset();
  };

  const n = Number(concurrency);
  const valid = model.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= 16;

  const saveSettings = () =>
    void save.run(async () => {
      onSaved(await api.update({ ai: form, grading: { concurrency: n } }));
      void check.run(form);
      return 'AI settings saved.';
    });

  return (
    <SettingsCard
      title="AI grading"
      description="Only an anonymous id and the answers are sent to the provider, never names or student IDs."
      error={save.error}
    >
      <div className="grid gap-4 md:grid-cols-3">
        <FormField label="Provider">
          <OptionSelect
            value={provider}
            onChange={(v) => choose(v as AiProvider)}
            options={PROVIDERS}
          />
        </FormField>
        <FormField label="Model">
          <Input
            value={model}
            maxLength={100}
            onChange={(e) => {
              setModel(e.target.value);
              check.reset();
            }}
          />
        </FormField>
        <FormField label="Answers graded at the same time (1–16)">
          <Input
            type="number"
            min={1}
            max={16}
            value={concurrency}
            onChange={(e) => setConcurrency(e.target.value)}
          />
        </FormField>
      </div>
      {provider !== 'gemini' && (
        <FormField label="Base URL (optional)">
          <Input
            value={baseUrl}
            maxLength={300}
            spellCheck={false}
            placeholder={DEFAULT_AI_BASE_URLS[provider]}
            onChange={(e) => {
              setBaseUrl(e.target.value);
              check.reset();
            }}
          />
        </FormField>
      )}
      <p className="text-xs text-muted-foreground">{HINTS[provider]}</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={save.busy || !valid} onClick={saveSettings}>
          Save AI settings
        </Button>
        <Button
          variant="outline"
          disabled={!valid || check.state?.running}
          onClick={() => void check.run(form)}
        >
          Test connection
        </Button>
      </div>
      <AiCheckStatus state={check.state} />

      {provider !== 'ollama' && (
        <>
          <Separator />
          <AiKeyForm
            key={provider}
            provider={provider}
            onChange={(saved) => (saved && valid ? void check.run(form) : check.reset())}
          />
        </>
      )}
    </SettingsCard>
  );
}
