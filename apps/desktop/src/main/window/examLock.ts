/** The slice of BrowserWindow the lock needs, so tests can use a fake. */
export interface LockableWindow {
  on(event: 'close', listener: (event: { preventDefault(): void }) => void): unknown;
  on(event: 'leave-full-screen', listener: () => void): unknown;
  setFullScreen(flag: boolean): void;
  isFullScreen(): boolean;
  isMinimized(): boolean;
  restore(): void;
  maximize(): void;
  isDestroyed(): boolean;
}

/**
 * While an exam is running the window cannot be closed (Alt+F4, close button, quit) and, unless
 * the teacher switched fullscreen off (M67), it is fullscreen. With fullscreen off it is a normal
 * window the student can minimize and resize. It is never always-on-top: ExamGuard monitors, it
 * does not block (CLAUDE.md).
 */
export class ExamLock {
  private active = false;
  /** The teacher's fullscreen switch; on until the exam says otherwise. */
  private fullscreen = true;
  private win: LockableWindow | null = null;

  /** `allowClose` is a dev escape hatch; the caller only sets it when the app is not packaged. */
  constructor(private readonly allowClose = false) {}

  attach(win: LockableWindow): void {
    this.win = win;
    win.on('close', (event) => {
      if (this.shouldBlockClose()) event.preventDefault();
    });
    win.on('leave-full-screen', () => {
      if (this.wantsFullScreen() && !this.allowClose && !win.isDestroyed()) win.setFullScreen(true);
    });
  }

  shouldBlockClose(): boolean {
    return this.active && !this.allowClose;
  }

  setActive(active: boolean): void {
    if (active === this.active) return;
    this.active = active;
    this.apply();
  }

  /** The teacher's switch, from the session state (M67). */
  setFullscreen(required: boolean): void {
    if (required === this.fullscreen) return;
    this.fullscreen = required;
    if (this.active) this.apply();
  }

  private wantsFullScreen(): boolean {
    return this.active && this.fullscreen;
  }

  private apply(): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    if (this.wantsFullScreen()) {
      if (win.isMinimized()) win.restore();
      win.setFullScreen(true);
      return;
    }
    if (win.isFullScreen()) win.setFullScreen(false);
    // A working exam with fullscreen off starts large; the student can minimize or resize it.
    if (this.active) win.maximize();
  }
}
