import type { INestApplication } from '@nestjs/common';
import type { GoalDto, HabitDto, JournalDto, JournalEntryDto, JournalSummaryDto, MilestoneDto, TaskDto } from '@todo/shared';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetDb, signup } from './utils';

describe('Journals, urgent todos & day tasks (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let auth: string;

  const http = () => request(app.getHttpServer());
  const get = (path: string, token = auth) => http().get(path).set('Authorization', token);
  const post = (path: string, body: object, token = auth) =>
    http().post(path).set('Authorization', token).send(body);
  const put = (path: string, body: object, token = auth) =>
    http().put(path).set('Authorization', token).send(body);
  const patch = (path: string, body: object, token = auth) =>
    http().patch(path).set('Authorization', token).send(body);
  const createTask = async (body: object) => (await post('/tasks', body).expect(201)).body as TaskDto;
  const journal = async (date: string) => (await get(`/journals/${date}`).expect(200)).body as JournalDto;
  const addEntry = async (date: string, body: object) =>
    (await post(`/journals/${date}/entries`, body).expect(201)).body as JournalEntryDto;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  beforeEach(async () => {
    await resetDb(prisma);
    auth = `Bearer ${(await signup(app)).accessToken}`;
  });

  afterAll(() => app.close());

  it('marks todos urgent and rejects urgent on events', async () => {
    const todo = await createTask({ kind: 'TODO', title: '보고서', urgent: true });
    expect(todo.urgent).toBe(true);
    const calm = (await patch(`/tasks/${todo.id}`, { urgent: false }).expect(200)).body as TaskDto;
    expect(calm.urgent).toBe(false);

    const event = await createTask({ kind: 'EVENT', title: '회의', startAt: '2026-12-04T01:00:00Z' });
    expect(event.urgent).toBe(false);
    await patch(`/tasks/${event.id}`, { urgent: true }).expect(400);
    await post('/tasks', { kind: 'EVENT', title: 'x', startAt: '2026-12-04T01:00:00Z', urgent: true }).expect(400);
  });

  it('lists the tasks of a day: events, todos due, todos completed', async () => {
    const from = '2026-11-09T15:00:00.000Z'; // 11/10 00:00 KST (오늘이 아닌 날)
    const to = '2026-11-10T14:59:59.999Z';
    await createTask({ kind: 'EVENT', title: '회의', startAt: '2026-11-10T01:00:00Z' });
    await createTask({ kind: 'TODO', title: '오늘 마감', dueAt: '2026-11-10T14:00:00Z' });
    const done = await createTask({ kind: 'TODO', title: '마감 없이 오늘 완료' });
    await patch(`/tasks/${done.id}`, { completed: true }).expect(200);
    await createTask({ kind: 'TODO', title: '내일 마감', dueAt: '2026-11-11T14:00:00Z' });
    await createTask({ kind: 'EVENT', title: '어제 일정', startAt: '2026-11-08T01:00:00Z' });

    // 완료 시각은 지금이므로 범위를 지금으로 잡아 확인한다.
    const now = Date.now();
    const today = (await get(`/tasks/day?from=${from}&to=${to}`).expect(200)).body as TaskDto[];
    expect(today.map((t) => t.title).sort()).toEqual(['오늘 마감', '회의']);
    const around = (
      await get(
        `/tasks/day?from=${new Date(now - 60_000).toISOString()}&to=${new Date(now + 60_000).toISOString()}`,
      ).expect(200)
    ).body as TaskDto[];
    expect(around.map((t) => t.title)).toContain('마감 없이 오늘 완료');

    await get(`/tasks/day?from=${to}&to=${from}`).expect(400);
  });

  it('writes a day review with task, habit and free cards in order', async () => {
    const date = '2026-12-04';
    expect(await journal(date)).toEqual({ date, mood: null, content: '', entries: [], updatedAt: null });

    const goal = (await post('/goals', { title: '토익 900점' }).expect(201)).body as GoalDto;
    const milestone = (await post('/milestones', { goalId: goal.id, title: 'RC 강의' }).expect(201))
      .body as MilestoneDto;
    const todo = await createTask({ kind: 'TODO', title: 'RC 3강', milestoneId: milestone.id });
    const habit = (await post('/habits', { goalId: goal.id, title: '단어 50개', frequency: 'DAILY' }).expect(201))
      .body as HabitDto;

    const a = await addEntry(date, { taskId: todo.id });
    expect(a).toMatchObject({
      source: 'TASK',
      title: 'RC 3강',
      taskKind: 'TODO',
      completed: false,
      goalTitle: '토익 900점',
      milestoneTitle: 'RC 강의',
      position: 0,
    });
    const b = await addEntry(date, { habitId: habit.id });
    expect(b).toMatchObject({ source: 'HABIT', title: '단어 50개', goalTitle: '토익 900점', position: 1 });
    // 맨 앞에 끼워 넣기
    const c = await addEntry(date, { title: '산책', position: 0 });
    expect(c.source).toBe('FREE');
    expect((await journal(date)).entries.map((e) => e.title)).toEqual(['산책', 'RC 3강', '단어 50개']);

    // 같은 할 일은 두 번 붙일 수 없다.
    await post(`/journals/${date}/entries`, { taskId: todo.id }).expect(409);
    await post(`/journals/${date}/entries`, {}).expect(400);

    // 평가·메모
    const rated = (
      await patch(`/journal-entries/${a.id}`, { rating: 4, note: '집중 잘 됨', remember: '패러프레이징 주의' }).expect(200)
    ).body as JournalEntryDto;
    expect(rated).toMatchObject({ rating: 4, note: '집중 잘 됨', remember: '패러프레이징 주의' });
    await patch(`/journal-entries/${a.id}`, { rating: 6 }).expect(400);
    await patch(`/journal-entries/${a.id}`, { title: '바꾸기' }).expect(400); // 원본이 있는 카드
    await patch(`/journal-entries/${c.id}`, { title: '저녁 산책' }).expect(200);

    // 순서 바꾸기
    const reordered = (await put(`/journals/${date}/entries/order`, { ids: [b.id, a.id, c.id] }).expect(200))
      .body as JournalDto;
    expect(reordered.entries.map((e) => e.title)).toEqual(['단어 50개', 'RC 3강', '저녁 산책']);
    await put(`/journals/${date}/entries/order`, { ids: [a.id, b.id] }).expect(400);

    // 기분·총평
    const updated = (await put(`/journals/${date}`, { mood: 5, content: '좋은 하루' }).expect(200)).body as JournalDto;
    expect(updated).toMatchObject({ mood: 5, content: '좋은 하루' });

    // 원본 할 일을 지워도 카드는 붙일 때의 제목으로 남는다.
    await http().delete(`/tasks/${todo.id}`).set('Authorization', auth).expect(204);
    const after = await journal(date);
    expect(after.entries.find((e) => e.id === a.id)).toMatchObject({ title: 'RC 3강', sourceDeleted: true, rating: 4 });

    // 카드 빼기 → 다시 붙일 수 있다.
    await http().delete(`/journal-entries/${b.id}`).set('Authorization', auth).expect(204);
    await addEntry(date, { habitId: habit.id });

    const summaries = (await get('/journals?from=2026-12-01&to=2026-12-31').expect(200)).body as JournalSummaryDto[];
    expect(summaries).toEqual([
      { date, mood: 5, entryCount: 3, averageRating: 4, hasContent: true },
    ]);
  });

  it('keeps journals private and validates dates', async () => {
    const other = `Bearer ${(await signup(app)).accessToken}`;
    const todo = await createTask({ kind: 'TODO', title: '내 할 일' });
    const entry = await addEntry('2026-12-04', { taskId: todo.id });

    await post('/journals/2026-12-04/entries', { taskId: todo.id }, other).expect(400);
    await patch(`/journal-entries/${entry.id}`, { rating: 1 }, other).expect(404);
    expect((await get('/journals/2026-12-04', other).expect(200)).body.entries).toEqual([]);
    await get('/journals/2026-1-4').expect(400);
  });

  it('lists milestones of all active goals', async () => {
    const g1 = (await post('/goals', { title: 'A' }).expect(201)).body as GoalDto;
    const g2 = (await post('/goals', { title: 'B' }).expect(201)).body as GoalDto;
    await post('/milestones', { goalId: g1.id, title: 'a1' }).expect(201);
    await post('/milestones', { goalId: g2.id, title: 'b1' }).expect(201);
    await patch(`/goals/${g2.id}`, { status: 'ACHIEVED' }).expect(200);
    const all = (await get('/milestones').expect(200)).body as MilestoneDto[];
    expect(all.map((m) => m.title)).toEqual(['a1']);
  });
});
