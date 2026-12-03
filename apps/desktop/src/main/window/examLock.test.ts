import { describe, expect, it } from 'vitest';
import { ExamLock, type LockableWindow } from './examLock.js';

function fakeWindow() {
  const handlers: Record<string, (event: { preventDefault(): void }) => void> = {};
  const win = {
    fullScreen: false,
    minimized: false,
    maximized: false,
    on: (event: string, listener: (event: { preventDefault(): void }) => void) => {
      handlers[event] = listener;
    },
    setFullScreen(flag: boolean) {
      win.fullScreen = flag;
    },
    isFullScreen: () => win.fullScreen,
    isMinimized: () => win.minimized,
    restore() {
      win.minimized = false;
    },
    maximize() {
      win.maximized = true;
    },
    isDestroyed: () => false,
  };
  const tryClose = () => {
    let prevented = false;
    handlers['close']?.({ preventDefault: () => (prevented = true) });
    return prevented;
  };
  const leaveFullScreen = () => {
    win.fullScreen = false;
    handlers['leave-full-screen']?.({ preventDefault: () => {} });
  };
  return { win, tryClose, leaveFullScreen };
}

function attached(allowClose = false) {
  const fake = fakeWindow();
  const lock = new ExamLock(allowClose);
  lock.attach(fake.win as LockableWindow);
  return { ...fake, lock };
}

describe('ExamLock', () => {
  it('lets the window close until an exam is running', () => {
    const { lock, tryClose } = attached();
    expect(tryClose()).toBe(false);
    expect(lock.shouldBlockClose()).toBe(false);
  });

  it('goes fullscreen and blocks close while active', () => {
    const { win, lock, tryClose } = attached();
    lock.setActive(true);
    expect(win.fullScreen).toBe(true);
    expect(tryClose()).toBe(true);
    expect(lock.shouldBlockClose()).toBe(true);
  });

  it('releases the window when the exam is no longer active', () => {
    const { win, lock, tryClose } = attached();
    lock.setActive(true);
    lock.setActive(false);
    expect(win.fullScreen).toBe(false);
    expect(tryClose()).toBe(false);
  });

  it('goes back to fullscreen if it is left during the exam', () => {
    const { win, lock, leaveFullScreen } = attached();
    lock.setActive(true);
    leaveFullScreen();
    expect(win.fullScreen).toBe(true);
  });

  it('does not block when the dev escape hatch is on', () => {
    const { lock, tryClose } = attached(true);
    lock.setActive(true);
    expect(tryClose()).toBe(false);
  });

  describe('fullscreen switched off by the teacher (M67)', () => {
    it('opens the exam as a large normal window that still cannot be closed', () => {
      const { win, lock, tryClose, leaveFullScreen } = attached();
      lock.setFullscreen(false);
      lock.setActive(true);
      expect(win.fullScreen).toBe(false);
      expect(win.maximized).toBe(true);
      expect(tryClose()).toBe(true);
      leaveFullScreen();
      expect(win.fullScreen).toBe(false);
    });

    it('leaves fullscreen mid-exam and goes back to it, restoring a minimized window', () => {
      const { win, lock } = attached();
      lock.setActive(true);
      lock.setFullscreen(false);
      expect(win.fullScreen).toBe(false);
      expect(win.maximized).toBe(true);
      win.minimized = true;
      lock.setFullscreen(true);
      expect(win.minimized).toBe(false);
      expect(win.fullScreen).toBe(true);
    });

    it('changes nothing before the exam is working', () => {
      const { win, lock } = attached();
      lock.setFullscreen(false);
      lock.setFullscreen(true);
      expect(win.fullScreen).toBe(false);
      expect(win.maximized).toBe(false);
    });
  });
});
