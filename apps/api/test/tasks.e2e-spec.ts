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
  const createTask = async (body: Record<string, unknown>, token = auth) =>
    (await http().post('/tasks').set('Authorization', token).send(body).expect(201))
      .body as TaskDto;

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

  it('creates, reads, updates and deletes a task', async () => {
    const created = await createTask({
      title: '  회의  ',
      startAt: '2026-12-10T01:00:00.000Z',
      endAt: '2026-12-10T02:00:00.000Z',
      priority: 'HIGH',
    });
    expect(created).toMatchObject({
      title: '회의',
      startAt: '2026-12-10T01:00:00.000Z',
      endAt: '2026-12-10T02:00:00.000Z',
      priority: 'HIGH',
      allDay: false,
      completed: false,
      completedAt: null,
    });

    await http()
      .get(`/tasks/${created.id}`)
      .set('Authorization', auth)
      .expect(200)
      .expect((res) => expect(res.body.id).toBe(created.id));

    const updated = await http()
      .patch(`/tasks/${created.id}`)
      .set('Authorization', auth)
      .send({ title: '팀 회의', completed: true })
      .expect(200);
    expect(updated.body).toMatchObject({ title: '팀 회의', completed: true });
    expect(updated.body.completedAt).toEqual(expect.any(String));

    await http().delete(`/tasks/${created.id}`).set('Authorization', auth).expect(204);
    await http().get(`/tasks/${created.id}`).set('Authorization', auth).expect(404);
    await http().delete(`/tasks/${created.id}`).set('Authorization', auth).expect(404);

    // 소프트 삭제: 행은 남아 있고 deletedAt만 설정됨
    const row = await prisma.task.findUnique({ where: { id: created.id } });
    expect(row?.deletedAt).toBeInstanceOf(Date);
  });

  it('keeps the original completedAt when completing twice, clears it on uncomplete', async () => {
    const task = await createTask({ title: 'a', completed: true });
    const again = await http()
      .patch(`/tasks/${task.id}`)
      .set('Authorization', auth)
      .send({ completed: true })
      .expect(200);
    expect(again.body.completedAt).toBe(task.completedAt);

    const undone = await http()
      .patch(`/tasks/${task.id}`)
      .set('Authorization', auth)
      .send({ completed: false })
      .expect(200);
    expect(undone.body).toMatchObject({ completed: false, completedAt: null });
  });

  it('validates time ranges on create and on merged update', async () => {
    await http()
      .post('/tasks')
      .set('Authorization', auth)
      .send({ title: 'x', startAt: '2026-12-10T02:00:00Z', endAt: '2026-12-10T01:00:00Z' })
      .expect(400);
    await http()
      .post('/tasks')
      .set('Authorization', auth)
      .send({ title: 'x', endAt: '2026-12-10T01:00:00Z' })
      .expect(400);
    await http().post('/tasks').set('Authorization', auth).send({ title: '' }).expect(400);

    const task = await createTask({
      title: 'x',
      startAt: '2026-12-10T01:00:00Z',
      endAt: '2026-12-10T02:00:00Z',
    });
    // startAt만 바꿔도 기존 endAt과 비교해 검증
    await http()
      .patch(`/tasks/${task.id}`)
      .set('Authorization', auth)
      .send({ startAt: '2026-12-10T03:00:00Z' })
      .expect(400);
  });

  it('lists tasks overlapping a calendar range', async () => {
    const inside = await createTask({
      title: 'inside',
      startAt: '2026-12-10T01:00:00Z',
      endAt: '2026-12-10T02:00:00Z',
    });
    const spanning = await createTask({
      title: 'spanning',
      startAt: '2026-11-25T00:00:00Z',
      endAt: '2026-12-05T00:00:00Z',
    });
    const due = await createTask({ title: 'due', dueAt: '2026-12-20T00:00:00Z' });
    const point = await createTask({ title: 'point', startAt: '2026-12-31T23:00:00Z' });
    await createTask({ title: 'outside', startAt: '2027-01-05T00:00:00Z' });
    await createTask({ title: 'no date' });

    const res = await http()
      .get('/tasks')
      .query({ from: '2026-12-01T00:00:00Z', to: '2026-12-31T23:59:59Z' })
      .set('Authorization', auth)
      .expect(200);

    const ids = (res.body as TaskDto[]).map((t) => t.id).sort();
    expect(ids).toEqual([inside.id, spanning.id, due.id, point.id].sort());

    await http()
      .get('/tasks')
      .query({ from: '2026-12-01T00:00:00Z' })
      .set('Authorization', auth)
      .expect(400);
  });

  it('filters by completion state', async () => {
    const done = await createTask({ title: 'done', completed: true });
    const open = await createTask({ title: 'open' });

    const completed = await http()
      .get('/tasks?completed=true')
      .set('Authorization', auth)
      .expect(200);
    expect((completed.body as TaskDto[]).map((t) => t.id)).toEqual([done.id]);

    const pending = await http()
      .get('/tasks?completed=false')
      .set('Authorization', auth)
      .expect(200);
    expect((pending.body as TaskDto[]).map((t) => t.id)).toEqual([open.id]);
  });

  it("does not expose other users' tasks", async () => {
    const mine = await createTask({ title: 'mine' });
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
