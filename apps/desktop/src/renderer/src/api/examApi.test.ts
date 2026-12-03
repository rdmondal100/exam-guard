import { describe, expect, it, vi } from 'vitest';
import { createExamApi } from './examApi';
import { TeacherApiError } from './teacherApi';

const CONNECTION = { baseUrl: 'http://127.0.0.1:47821', token: 'tok' };
const EXAM = {
  id: 'e1',
  title: 'Midterm',
  state: 'draft',
  durationMin: 90,
  classListId: null,
  classListName: null,
  monitoring: {
    screenshotOnSwitch: true,
    screenshotOnTitleChange: true,
    screenshotIntervalSec: 20,
    minScreenshotGapSec: 5,
    highSeverityApps: [],
    graceSec: 60,
  },
  filesEnabled: true,
  pasteAllowed: false,
  fullscreen: true,
  practice: false,
  createdAt: 1,
  updatedAt: 1,
};

function reply(status: number, body: unknown): typeof fetch {
  return vi.fn(
    async () => new Response(JSON.stringify(body), { status }),
  ) as unknown as typeof fetch;
}

describe('createExamApi', () => {
  it('lists and validates exams', async () => {
    const fetchFn = reply(200, [EXAM]);
    expect(await createExamApi(CONNECTION, fetchFn).list()).toHaveLength(1);
    expect(vi.mocked(fetchFn).mock.calls[0]?.[0]).toBe('http://127.0.0.1:47821/api/v1/exams');
  });

  it('creates with POST', async () => {
    const fetchFn = reply(201, EXAM);
    await createExamApi(CONNECTION, fetchFn).create({ title: 'Midterm', durationMin: 90 });
    const [, init] = vi.mocked(fetchFn).mock.calls[0] ?? [];
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ title: 'Midterm', durationMin: 90 }));
  });

  it('updates with PATCH and an encoded id', async () => {
    const fetchFn = reply(200, EXAM);
    await createExamApi(CONNECTION, fetchFn).update('a/b', { title: 'x' });
    const [url, init] = vi.mocked(fetchFn).mock.calls[0] ?? [];
    expect(url).toBe('http://127.0.0.1:47821/api/v1/exams/a%2Fb');
    expect(init?.method).toBe('PATCH');
  });

  it('duplicates with POST and deletes with DELETE', async () => {
    const dup = reply(201, EXAM);
    await createExamApi(CONNECTION, dup).duplicate('e1');
    expect(vi.mocked(dup).mock.calls[0]?.[0]).toBe(
      'http://127.0.0.1:47821/api/v1/exams/e1/duplicate',
    );
    const del = reply(200, { ok: true });
    await createExamApi(CONNECTION, del).remove('e1');
    expect(vi.mocked(del).mock.calls[0]?.[1]?.method).toBe('DELETE');
  });

  it('surfaces invalid_state as a TeacherApiError', async () => {
    const fetchFn = reply(409, { error: { code: 'invalid_state', message: 'no' } });
    const err = await createExamApi(CONNECTION, fetchFn)
      .remove('e1')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TeacherApiError);
    expect(err).toMatchObject({ status: 409, code: 'invalid_state' });
  });

  describe('hosting', () => {
    const INFO = {
      pin: '004217',
      addresses: ['192.168.1.7'],
      port: 47820,
      fpCode: '7ACN',
      terminal: { enabled: false, until: null },
      terminalPendingMinutes: null,
      deadline: null,
      extensionMin: 0,
    };

    it('hosts with POST and validates the reply', async () => {
      const fetchFn = reply(200, INFO);
      expect(await createExamApi(CONNECTION, fetchFn).host('e1')).toEqual(INFO);
      const [url, init] = vi.mocked(fetchFn).mock.calls[0] ?? [];
      expect(url).toBe('http://127.0.0.1:47821/api/v1/exams/e1/host');
      expect(init?.method).toBe('POST');
    });

    it('stops hosting with POST', async () => {
      const fetchFn = reply(200, { ok: true });
      await createExamApi(CONNECTION, fetchFn).stopHosting('e1');
      expect(vi.mocked(fetchFn).mock.calls[0]?.[0]).toBe(
        'http://127.0.0.1:47821/api/v1/exams/e1/stop-hosting',
      );
    });

    it('starts the exam with POST and validates the reply', async () => {
      const fetchFn = reply(200, { ok: true, startedAt: 1000, deadline: 61000 });
      const result = await createExamApi(CONNECTION, fetchFn).start('e1');
      expect(result).toEqual({ ok: true, startedAt: 1000, deadline: 61000 });
      expect(vi.mocked(fetchFn).mock.calls[0]?.[0]).toBe(
        'http://127.0.0.1:47821/api/v1/exams/e1/start',
      );
    });

    it('ends the exam with POST', async () => {
      const fetchFn = reply(200, { ok: true });
      await createExamApi(CONNECTION, fetchFn).end('e1');
      const [url, init] = vi.mocked(fetchFn).mock.calls[0] ?? [];
      expect(url).toBe('http://127.0.0.1:47821/api/v1/exams/e1/end');
      expect(init?.method).toBe('POST');
    });

    it('sends a per-student action to the student route', async () => {
      const fetchFn = reply(200, {
        ok: true,
        studentState: 'active',
        deadline: 5,
        delivered: true,
      });
      const result = await createExamApi(CONNECTION, fetchFn).studentAction('e1', 's9', {
        type: 'extend',
        minutes: 5,
      });
      const [url, init] = vi.mocked(fetchFn).mock.calls[0] ?? [];
      expect(url).toBe('http://127.0.0.1:47821/api/v1/exams/e1/students/s9/actions');
      expect(JSON.parse(String(init?.body))).toEqual({ type: 'extend', minutes: 5 });
      expect(result.deadline).toBe(5);
    });

    it('sends extend_all and broadcast to the exam actions route (M36)', async () => {
      const extend = reply(200, { ok: true, deadline: 9, extensionMin: 10 });
      expect(await createExamApi(CONNECTION, extend).extendAll('e1', 10)).toMatchObject({
        deadline: 9,
      });
      const [url, init] = vi.mocked(extend).mock.calls[0] ?? [];
      expect(url).toBe('http://127.0.0.1:47821/api/v1/exams/e1/actions');
      expect(JSON.parse(String(init?.body))).toEqual({ type: 'extend_all', minutes: 10 });

      const cast = reply(200, { ok: true, sent: 3, delivered: 2 });
      await createExamApi(CONNECTION, cast).broadcast('e1', { kind: 'info', text: 'hi' });
      const body: unknown = JSON.parse(String(vi.mocked(cast).mock.calls[0]?.[1]?.body));
      expect(body).toEqual({ type: 'broadcast', kind: 'info', text: 'hi' });
    });

    it('reads the audit log with GET (M36)', async () => {
      const row = {
        id: 1,
        action: 'start',
        examStudentId: null,
        studentCode: null,
        studentName: null,
        payload: {},
        ts: 4,
      };
      const fetchFn = reply(200, { actions: [row] });
      expect(await createExamApi(CONNECTION, fetchFn).auditLog('e1')).toEqual([row]);
      const [url, init] = vi.mocked(fetchFn).mock.calls[0] ?? [];
      expect(url).toBe('http://127.0.0.1:47821/api/v1/exams/e1/actions');
      expect(init?.method ?? 'GET').toBe('GET');
    });

    it('asks for the monitoring view of the events', async () => {
      const fetchFn = reply(200, { events: [] });
      await createExamApi(CONNECTION, fetchFn).events('e1');
      expect(vi.mocked(fetchFn).mock.calls[0]?.[0]).toBe(
        'http://127.0.0.1:47821/api/v1/exams/e1/events?view=monitoring',
      );
    });

    it('sets the terminal switch with a terminal action', async () => {
      const result = { ok: true, terminal: { enabled: true, until: 5000 }, pendingMinutes: null };
      const fetchFn = reply(200, result);
      expect(await createExamApi(CONNECTION, fetchFn).setTerminal('e1', true, 30)).toEqual(result);
      const [url, init] = vi.mocked(fetchFn).mock.calls[0] ?? [];
      expect(url).toBe('http://127.0.0.1:47821/api/v1/exams/e1/actions');
      expect(JSON.parse(String(init?.body))).toEqual({
        type: 'terminal',
        enabled: true,
        minutes: 30,
      });
      const off = reply(200, { ...result, terminal: { enabled: false, until: null } });
      await createExamApi(CONNECTION, off).setTerminal('e1', false);
      expect(JSON.parse(String(vi.mocked(off).mock.calls[0]?.[1]?.body))).toEqual({
        type: 'terminal',
        enabled: false,
      });
    });

    it('reads a student terminal log', async () => {
      const log = { events: [], transcript: 'PS> dir', truncated: false };
      const fetchFn = reply(200, log);
      expect(await createExamApi(CONNECTION, fetchFn).terminalLog('e1', 's 1')).toEqual(log);
      expect(vi.mocked(fetchFn).mock.calls[0]?.[0]).toBe(
        'http://127.0.0.1:47821/api/v1/exams/e1/students/s%201/terminal',
      );
    });

    it('reads a student answer sheet (M65)', async () => {
      const sheet = {
        source: 'latest',
        submittedAt: null,
        receiptHash: null,
        answers: [
          {
            questionId: 'q1',
            position: 1,
            type: 'code',
            body: 'Sum',
            maxMarks: 5,
            language: 'c',
            content: 'int main(){}',
            answered: true,
            savedAt: 10,
            grade: null,
          },
        ],
      };
      const fetchFn = reply(200, sheet);
      expect(await createExamApi(CONNECTION, fetchFn).studentAnswers('e1', 's1')).toEqual(sheet);
      expect(vi.mocked(fetchFn).mock.calls[0]?.[0]).toBe(
        'http://127.0.0.1:47821/api/v1/exams/e1/students/s1/answers',
      );
    });

    it('returns null when the exam is not hosted, and rethrows other errors', async () => {
      const none = reply(404, { error: { code: 'not_hosting', message: 'Not hosting' } });
      expect(await createExamApi(CONNECTION, none).hosting('e1')).toBeNull();
      const bad = reply(500, { error: { code: 'boom', message: 'boom' } });
      await expect(createExamApi(CONNECTION, bad).hosting('e1')).rejects.toBeInstanceOf(
        TeacherApiError,
      );
    });

    it('surfaces port_in_use', async () => {
      const fetchFn = reply(409, { error: { code: 'port_in_use', message: 'busy' } });
      await expect(createExamApi(CONNECTION, fetchFn).host('e1')).rejects.toMatchObject({
        code: 'port_in_use',
      });
    });
  });
});
