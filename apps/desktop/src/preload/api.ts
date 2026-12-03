import type {
  AiKeyProvider,
  AiKeyStatus,
  DataFolderInfo,
  DataFolderMoveResult,
  AnswerSaveRequest,
  TeacherMessageToStudent,
  PasteBlockedReport,
  LargeInsertionReport,
  RestoreResult,
  AnswerStatus,
  SubmitOutcome,
  AppInfo,
  DiscoveredHost,
  ExamFilesStatus,
  FileCreateRequest,
  FileReadResult,
  FileRenameRequest,
  FileWriteRequest,
  FilesList,
  FilesListRequest,
  FilesResult,
  JoinAttempt,
  JoinConfirmResult,
  JoinResult,
  ProbeRequest,
  ProbeResult,
  RunRequestInput,
  RunResult,
  RunSize,
  ServerConnection,
  ServerStatus,
  SessionState,
  SessionStatus,
  TerminalExit,
  TerminalOpenResult,
  TerminalSize,
  TerminalStatus,
  ThemeSource,
  ReadinessReport,
} from '@examguard/shared';

/** The only surface the renderer gets: `window.examguard`. */
export interface ExamGuardApi {
  getInfo(): Promise<AppInfo>;
  /** Teacher mode only. `null` while the server has not started. */
  getServerConnection(): Promise<ServerConnection | null>;
  getServerStatus(): Promise<ServerStatus>;
  /** Returns an unsubscribe function. */
  onServerStatus(listener: (status: ServerStatus) => void): () => void;
  /** Student mode: start browsing for teachers over mDNS. Returns the hosts known so far. */
  startDiscovery(): Promise<DiscoveredHost[]>;
  stopDiscovery(): Promise<void>;
  /** Returns an unsubscribe function. */
  onDiscoveryHosts(listener: (hosts: DiscoveredHost[]) => void): () => void;
  /** Contacts a host (mDNS or manual IP), pins its cert and reads its info. */
  probeHost(request: ProbeRequest): Promise<ProbeResult>;
  /** Student mode: join the pinned host. The session token stays in main. */
  joinExam(attempt: JoinAttempt): Promise<JoinResult>;
  /** Student mode: the monitoring notice was accepted. */
  confirmJoin(): Promise<JoinConfirmResult>;
  /** Student mode: open the live session socket after the notice. Status arrives below. */
  startSession(): Promise<void>;
  /** A session left by an earlier run of this app, or `null`: rejoin without the PIN. */
  resumeSession(): Promise<JoinResult | null>;
  /** Forget the stored session (the student leaves the exam). Unsent work stays queued. */
  leaveSession(): Promise<void>;
  /** The editors' content after a restart: the server's versions plus unsent local saves. */
  restoreAnswers(): Promise<RestoreResult>;
  /** Returns an unsubscribe function. */
  onSessionStatus(listener: (status: SessionStatus) => void): () => void;
  /** Exam state (state, deadline, questions) after each welcome and push. Returns an unsubscribe. */
  onSessionExam(listener: (state: SessionState) => void): () => void;
  /** A teacher message or warning (M35), each id once. Returns an unsubscribe. */
  onTeacherMessage(listener: (message: TeacherMessageToStudent) => void): () => void;
  /** Student mode: autosave one answer buffer. Main numbers it and re-sends it until the server acks. */
  saveAnswer(request: AnswerSaveRequest): Promise<void>;
  /**
   * Student mode: make the answers final. Resolves when the server has answered (possibly after a
   * reconnect); the receipt then arrives through `onSessionExam` as `state.receipt`.
   */
  submitExam(): Promise<SubmitOutcome>;
  /** Student mode: a paste of text from outside the exam was blocked (M25); main logs it. */
  reportPasteBlocked(report: PasteBlockedReport): Promise<void>;
  /** Student mode: a burst of text far faster than typing (M27); main logs it. */
  reportLargeInsertion(report: LargeInsertionReport): Promise<void>;
  /** How many saves wait for the server. Returns an unsubscribe function. */
  onAnswerStatus(listener: (status: AnswerStatus) => void): () => void;
  /** Student mode: compile and run code on this PC (one at a time). Resolves when it ends. */
  runCode(request: RunRequestInput): Promise<RunResult>;
  /** Stops the current run, if any. */
  stopRun(): Promise<void>;
  /** Keystrokes for the running program of an interactive run. */
  runInput(data: string): void;
  resizeRun(size: RunSize): void;
  /** Output of an interactive run, as it is produced. Returns an unsubscribe function. */
  onRunData(listener: (data: string) => void): () => void;
  /** Student mode: the project folder (the exam workspace). A call can be refused with a message. */
  filesList(request: FilesListRequest): Promise<FilesResult<FilesList>>;
  filesRead(path: string): Promise<FilesResult<FileReadResult>>;
  filesWrite(request: FileWriteRequest): Promise<FilesResult<null>>;
  filesCreate(request: FileCreateRequest): Promise<FilesResult<null>>;
  filesRename(request: FileRenameRequest): Promise<FilesResult<null>>;
  filesRemove(path: string): Promise<FilesResult<null>>;
  /** Student mode: how the download of the teacher's exam files is going. */
  examFilesStatus(): Promise<ExamFilesStatus>;
  /** Tries the failed downloads again. */
  retryExamFiles(): Promise<void>;
  /** Returns an unsubscribe function. */
  onExamFilesStatus(listener: (status: ExamFilesStatus) => void): () => void;
  /** Student mode: may the exam terminal open now, and is one already running. */
  terminalStatus(): Promise<TerminalStatus>;
  /** Starts the exam terminal (or resizes the one already running). */
  openTerminal(size: TerminalSize): Promise<TerminalOpenResult>;
  /** Keystrokes and pasted text for the shell. */
  terminalInput(data: string): void;
  resizeTerminal(size: TerminalSize): void;
  /** Kills the shell and everything started from it. */
  closeTerminal(): Promise<void>;
  /** Shell output. Returns an unsubscribe function. */
  onTerminalData(listener: (data: string) => void): () => void;
  /** The shell ended or was closed. Returns an unsubscribe function. */
  onTerminalExit(listener: (exit: TerminalExit) => void): () => void;
  /** Teacher mode (M42): shows `exports/<fileName>` in Explorer; false when the file is gone. */
  revealExport(fileName: string): Promise<boolean>;
  /** Teacher mode (M43): whether an AI key is saved; never the key itself. */
  aiKeyStatus(provider: AiKeyProvider): Promise<AiKeyStatus>;
  /** Saves the key encrypted in main. Rejects when Windows cannot encrypt it. */
  setAiKey(provider: AiKeyProvider, apiKey: string): Promise<AiKeyStatus>;
  clearAiKey(provider: AiKeyProvider): Promise<AiKeyStatus>;
  /** Teacher mode (M44): where the data folder is. */
  dataFolderInfo(): Promise<DataFolderInfo>;
  /** Opens the data folder in Explorer. */
  openDataFolder(): Promise<void>;
  /** A folder picker; `null` when cancelled. */
  chooseDataFolder(): Promise<string | null>;
  /** Moves the data (`null`: back to the profile folder). The server restarts, so sign in again. */
  moveDataFolder(path: string | null): Promise<DataFolderMoveResult>;
  /** Student app (M57): shut this PC down; refused until the answers are submitted. */
  shutdownPc(): Promise<void>;
  /** Student app (M54): the lobby readiness check's last result, `null` before it ran. */
  readinessReport(): Promise<ReadinessReport | null>;
  /** A new readiness result. Returns an unsubscribe function. */
  onReadiness(listener: (report: ReadinessReport) => void): () => void;
  /** The colour theme (M51): system, light or dark, kept per profile. */
  getTheme(): Promise<ThemeSource>;
  setTheme(theme: ThemeSource): Promise<ThemeSource>;
}

/** Methods both apps expose. */
const COMMON_METHODS = [
  'getInfo',
  'getTheme',
  'setTheme',
] as const satisfies readonly (keyof ExamGuardApi)[];

/** Methods only the teacher app exposes (M52); everything else is the student app's. */
const TEACHER_METHODS = [
  'getServerConnection',
  'getServerStatus',
  'onServerStatus',
  'revealExport',
  'aiKeyStatus',
  'setAiKey',
  'clearAiKey',
  'dataFolderInfo',
  'openDataFolder',
  'chooseDataFolder',
  'moveDataFolder',
] as const satisfies readonly (keyof ExamGuardApi)[];

/** Whether a method belongs on `window.examguard` in the given app. */
export function exposedIn(app: 'teacher' | 'student', method: string): boolean {
  if ((COMMON_METHODS as readonly string[]).includes(method)) return true;
  const teacherOnly = (TEACHER_METHODS as readonly string[]).includes(method);
  return app === 'teacher' ? teacherOnly : !teacherOnly;
}
