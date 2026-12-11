import type { INestApplication } from '@nestjs/common';
import type { TaskDto } from '@todo/shared';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetDb, signup } from './utils';

describe('Tasks (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let auth: string;

  const http = () => request(app.getHttpServer());
  const post = (body: Record<string, unknown>) =>
    http().post('/tasks').set('Authorization', auth).send(body);
  const patch = (id: string, body: Record<string, unknown>) =>
    http().patch(`/tasks/${id}`).set('Authorization', auth).send(body);
  const createEvent = async (body: Record<string, unknown>) =>
    (await post({ kind: 'EVENT', ...body }).expect(201)).body as TaskDto;
  const createTodo = async (body: Record<string, unknown>) =>
    (await post({ kind: 'TODO', ...body }).expect(201)).body as TaskDto;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  beforeEach(async () => {
    await resetDb(prisma);
    auth = `Bearer ${(await signup(app)).accessToken}`;
  });

  afterAll(() => app.close());

  it('requires authentication', async () => {
    await http().get('/tasks').expect(401);
  });

  describe('events', () => {
    it('creates, reads, updates and soft-deletes an event', async () => {
      const created = await createEvent({
        title: '  회의  ',
        startAt: '2026-12-10T01:00:00.000Z',
        endAt: '2026-12-10T02:00:00.000Z',
      });
      expect(created).toMatchObject({
        kind: 'EVENT',
        title: '회의',
        startAt: '2026-12-10T01:00:00.000Z',
        endAt: '2026-12-10T02:00:00.000Z',
        allDay: false,
        dueAt: null,
        completed: false,
      });

      await http()
        .get(`/tasks/${created.id}`)
        .set('Authorization', auth)
        .expect(200)
        .expect((res) => expect(res.body.id).toBe(created.id));

      const updated = await patch(created.id, { title: '팀 회의' }).expect(200);
      expect(updated.body.title).toBe('팀 회의');

      await http().delete(`/tasks/${created.id}`).set('Authorization', auth).expect(204);
      await http().get(`/tasks/${created.id}`).set('Authorization', auth).expect(404);
      await http().delete(`/tasks/${created.id}`).set('Authorization', auth).expect(404);

      // 소프트 삭제: 행은 남아 있고 deletedAt만 설정됨
      const row = await prisma.task.findUnique({ where: { id: created.id } });
      expect(row?.deletedAt).toBeInstanceOf(Date);
    });

    it('requires a start time and validates time ranges (also after merging)', async () => {
      await post({ kind: 'EVENT', title: 'x' }).expect(400);
      await post({
        kind: 'EVENT',
        title: 'x',
        startAt: '2026-12-10T02:00:00Z',
        endAt: '2026-12-10T01:00:00Z',
      }).expect(400);
      await post({ kind: 'EVENT', title: '', startAt: '2026-12-10T02:00:00Z' }).expect(400);

      const event = await createEvent({
        title: 'x',
        startAt: '2026-12-10T01:00:00Z',
        endAt: '2026-12-10T02:00:00Z',
      });
      // startAt만 바꿔도 기존 endAt과 비교해 검증
      await patch(event.id, { startAt: '2026-12-10T03:00:00Z' }).expect(400);
    });
  });

  describe('todos', () => {
    it('creates a todo with due date and priority', async () => {
      const todo = await createTodo({
        title: '보고서 제출',
        dueAt: '2026-12-20T09:00:00.000Z',
        priority: 'HIGH',
      });
      expect(todo).toMatchObject({
        kind: 'TODO',
        dueAt: '2026-12-20T09:00:00.000Z',
        priority: 'HIGH',
        startAt: null,
        reminders: [],
        completed: false,
      });
    });

    it('keeps the original completedAt when completing twice, clears it on uncomplete', async () => {
      const todo = await createTodo({ title: 'a', completed: true });
      const again = await patch(todo.id, { completed: true }).expect(200);
      expect(again.body.completedAt).toBe(todo.completedAt);

      const undone = await patch(todo.id, { completed: false }).expect(200);
      expect(undone.body).toMatchObject({ completed: false, completedAt: null });
    });
  });

  describe('kind rules', () => {
    it('requires a kind and rejects fields of the other kind on create', async () => {
      await post({ title: 'no kind' }).expect(400);
      await post({ kind: 'TODO', title: 'x', startAt: '2026-12-10T01:00:00Z' }).expect(400);
      await post({ kind: 'EVENT', title: 'x', startAt: '2026-12-10T01:00:00Z', completed: true }).expect(400);
      await post({ kind: 'EVENT', title: 'x', startAt: '2026-12-10T01:00:00Z', dueAt: null }).expect(400);
    });

    it('rejects fields of the other kind on update', async () => {
      const event = await createEvent({ title: 'e', startAt: '2026-12-10T01:00:00Z' });
      const todo = await createTodo({ title: 't' });

      const res = await patch(event.id, { completed: true }).expect(400);
      expect(res.body.message).toContain('completed');
      await patch(event.id, { priority: 'HIGH' }).expect(400);
      await patch(todo.id, { startAt: '2026-12-10T01:00:00Z' }).expect(400);
      await patch(todo.id, { allDay: true }).expect(400);
      await patch(todo.id, { kind: 'EVENT' }).expect(400); // 종류는 바꿀 수 없음
    });
  });

  it('lists events overlapping a calendar range and todos due in it', async () => {
    const inside = await createEvent({
      title: 'inside',
      startAt: '2026-12-10T01:00:00Z',
      endAt: '2026-12-10T02:00:00Z',
    });
    const spanning = await createEvent({
      title: 'spanning',
      startAt: '2026-11-25T00:00:00Z',
      endAt: '2026-12-05T00:00:00Z',
    });
    const due = await createTodo({ title: 'due', dueAt: '2026-12-20T00:00:00Z' });
    const point = await createEvent({ title: 'point', startAt: '2026-12-31T23:00:00Z' });
    await createEvent({ title: 'outside', startAt: '2027-01-05T00:00:00Z' });
    await createTodo({ title: 'no date' });

    const range = { from: '2026-12-01T00:00:00Z', to: '2026-12-31T23:59:59Z' };
    const res = await http().get('/tasks').query(range).set('Authorization', auth).expect(200);
    const ids = (res.body as TaskDto[]).map((t) => t.id).sort();
    expect(ids).toEqual([inside.id, spanning.id, due.id, point.id].sort());

    const eventsOnly = await http()
      .get('/tasks')
      .query({ ...range, kind: 'EVENT' })
      .set('Authorization', auth)
      .expect(200);
    expect((eventsOnly.body as TaskDto[]).map((t) => t.id).sort()).toEqual(
      [inside.id, spanning.id, point.id].sort(),
    );

    await http()
      .get('/tasks')
      .query({ from: '2026-12-01T00:00:00Z' })
      .set('Authorization', auth)
      .expect(400);
  });

  it('filters todos by completion state', async () => {
    const done = await createTodo({ title: 'done', completed: true });
    const open = await createTodo({ title: 'open' });

    const completed = await http()
      .get('/tasks?completed=true')
      .set('Authorization', auth)
      .expect(200);
    expect((completed.body as TaskDto[]).map((t) => t.id)).toEqual([done.id]);

    const pending = await http()
      .get('/tasks?completed=false&kind=TODO')
      .set('Authorization', auth)
      .expect(200);
    expect((pending.body as TaskDto[]).map((t) => t.id)).toEqual([open.id]);
  });

  it("does not expose other users' tasks", async () => {
    const mine = await createTodo({ title: 'mine' });
    const other = `Bearer ${(await signup(app)).accessToken}`;

    await http().get(`/tasks/${mine.id}`).set('Authorization', other).expect(404);
    await http().patch(`/tasks/${mine.id}`).set('Authorization', other).send({ title: 'x' }).expect(404);
    await http().delete(`/tasks/${mine.id}`).set('Authorization', other).expect(404);
    const list = await http().get('/tasks').set('Authorization', other).expect(200);
    expect(list.body).toEqual([]);
  });

  it('rejects malformed ids', async () => {
    await http().get('/tasks/not-a-uuid').set('Authorization', auth).expect(400);
  });
});
