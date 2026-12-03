import { useEffect, useState } from 'react';
import type { SessionState, SessionStatus } from '@examguard/shared';
import { useRestoreAnswers } from '@/lib/restoreAnswers';
import { useSessionExit } from '@/hooks/useSessionExit';
import { ExamLockedOverlay } from '@/components/student/ExamLockedOverlay';
import { ExamPausedOverlay } from '@/components/student/ExamPausedOverlay';
import { TeacherMessagePopup } from '@/components/student/TeacherMessagePopup';
import { ExamEndedScreen } from './ExamEndedScreen';
import { ExamScreen } from './ExamScreen';
import { LobbyScreen } from './LobbyScreen';
import { ReceiptScreen } from './ReceiptScreen';
import { RestoringScreen } from './RestoringScreen';
import { SessionOverScreen } from './SessionOverScreen';

/** Still taking the exam: not submitted and not ended by the teacher. */
const studentWorking = (exam: SessionState | null) =>
  exam?.studentState !== 'submitted' && exam?.studentState !== 'ended_by_teacher';

interface Props {
  name: string;
  examTitle: string;
  /** Forget this exam on this computer and go back to finding one. */
  onLeave: () => void;
}

/** Opens the live session and shows the lobby until the exam runs, then the exam. */
export function SessionScreen(props: Props) {
  return (
    <>
      <SessionBody {...props} />
      <TeacherMessagePopup />
    </>
  );
}

function SessionBody({ name, examTitle, onLeave }: Props) {
  const [status, setStatus] = useState<SessionStatus>({ link: 'connecting', offsetMs: null });
  const [exam, setExam] = useState<SessionState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const offStatus = window.examguard.onSessionStatus(setStatus);
    const offExam = window.examguard.onSessionExam(setExam);
    window.examguard.startSession().catch(() => setError('Could not start the live connection.'));
    return () => {
      offStatus();
      offExam();
    };
  }, []);

  const examOpen =
    exam?.examState === 'running' && !!exam.questions && exam.deadline !== null && !exam.receipt;
  const restore = useRestoreAnswers(examOpen);
  const exit = useSessionExit(exam, status, examOpen && studentWorking(exam));

  if (exit) {
    return (
      <SessionOverScreen
        name={name}
        examTitle={examTitle}
        exit={exit}
        reason={status.reason}
        onLeave={onLeave}
      />
    );
  }
  if (examOpen && restore.state.name !== 'ready') {
    return (
      <RestoringScreen
        error={restore.state.name === 'failed' ? restore.state.message : null}
        onRetry={restore.retry}
      />
    );
  }
  if (exam?.receipt) {
    return (
      <ReceiptScreen
        name={name}
        examTitle={examTitle}
        receipt={exam.receipt}
        questions={exam.questions}
        examEnded={exam.examState !== 'running'}
        endedByTeacher={exam.studentState === 'ended_by_teacher'}
      />
    );
  }
  if (exam?.examState === 'running' && exam.questions && exam.deadline !== null) {
    const pausedAt = exam.pausedAt ?? null;
    return (
      <>
        <ExamScreen
          name={name}
          examTitle={examTitle}
          questions={exam.questions}
          deadline={exam.deadline}
          pausedAt={pausedAt}
          frozen={pausedAt !== null || exam.locked}
          terminalOn={exam.terminal.enabled}
          filesOn={exam.filesEnabled}
          pasteAllowed={exam.pasteAllowed ?? false}
          practice={exam.practice ?? false}
          status={status}
        />
        {pausedAt !== null ? (
          <ExamPausedOverlay pausedAt={pausedAt} deadline={exam.deadline} status={status} />
        ) : (
          exam.locked && <ExamLockedOverlay />
        )}
      </>
    );
  }
  if (exam && ['ended', 'grading', 'in_review', 'finalized'].includes(exam.examState)) {
    return <ExamEndedScreen name={name} examTitle={examTitle} />;
  }
  return (
    <LobbyScreen
      name={name}
      examTitle={examTitle}
      status={status}
      error={error}
      onLeave={onLeave}
    />
  );
}
