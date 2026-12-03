import { RECOVERY_QUESTIONS, type RecoveryQuestionId } from '@examguard/shared';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { questionText, type RecoveryDraft } from '@/lib/recoveryDraft';
import { FormField } from '../common/FormField';

interface Props {
  value: RecoveryDraft;
  onChange: (next: RecoveryDraft) => void;
  /** The questions are given (recovering): only the answers are typed. */
  fixed?: boolean;
}

/** The three recovery questions with their answers (M68). */
export function RecoveryQuestionsFields({ value, onChange, fixed = false }: Props) {
  const set = (index: number, patch: Partial<RecoveryDraft[number]>) =>
    onChange(value.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const taken = new Set(value.map((row) => row.questionId));

  return (
    <div className="flex flex-col gap-4">
      {value.map((row, i) => (
        <div key={i} className="flex flex-col gap-2">
          {!fixed && (
            <Select
              value={row.questionId}
              onValueChange={(id) => set(i, { questionId: id as RecoveryQuestionId })}
            >
              <SelectTrigger className="w-full" aria-label={`Question ${i + 1}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RECOVERY_QUESTIONS.map((q) => (
                  <SelectItem
                    key={q.id}
                    value={q.id}
                    disabled={q.id !== row.questionId && taken.has(q.id)}
                  >
                    {q.text}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <FormField label={fixed ? questionText(row.questionId) : `Answer ${i + 1}`}>
            <Input
              autoComplete="off"
              value={row.answer}
              onChange={(e) => set(i, { answer: e.target.value })}
            />
          </FormField>
        </div>
      ))}
    </div>
  );
}
