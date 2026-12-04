import type { INestApplication } from '@nestjs/common';
import type { Page, TaskDto, UpcomingReminderDto } from '@todo/shared';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetDb, signup } from './utils';

describe('Reminders & archive (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let auth: string;

  const http = () => request(app.getHttpServer());
  const createTask = async (body: Record<string, unknown>) =>
    (await http().post('/tasks').set('Authorization', auth).send(body).expect(201)).body as TaskDto;
  const patch = (id: string, body: Record<string, unknown>) =>
    http().patch(`/tasks/${id}`).set('Authorization', auth).send(body);
  const upcoming = async (from: string, to: string) =>
    (await http().get('/reminders').query({ from, to }).set('Authorization', auth).expect(200))
      .body as UpcomingReminderDto[];

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  beforeEach(async () => {
    await resetDb(prisma);
    auth = `Bearer ${(await signup(app)).accessToken}`;
  });

  afterAll(() => app.close());

  describe('reminders', () => {
    it('schedules reminders relative to startAt and lists upcoming ones', async () => {
      const task = await createTask({
        title: '회의',
        startAt: '2026-12-10T10:00:00Z',
        reminders: [60, 10, 10],
      });
      expect(task.reminders).toEqual([10, 60]);

      const list = await upcoming('2026-12-10T00:00:00Z', '2026-12-10T23:59:59Z');
      expect(list.map((r) => [r.title, r.remindAt, r.offsetMinutes])).toEqual([
        ['회의', '2026-12-10T09:00:00.000Z', 60],
        ['회의', '2026-12-10T09:50:00.000Z', 10],
      ]);
    });

    it('falls back to dueAt when there is no startAt', async () => {
      await createTask({ title: '제출', dueAt: '2026-12-20T15:00:00Z', reminders: [1440] });
      const list = await upcoming('2026-12-19T00:00:00Z', '2026-12-20T00:00:00Z');
      expect(list.map((r) => r.remindAt)).toEqual(['2026-12-19T15:00:00.000Z']);
    });

    it('rejects reminders without any time', async () => {
      await http()
        .post('/tasks')
        .set('Authorization', auth)
        .send({ title: 'x', reminders: [10] })
        .expect(400);
    });

    it('moves reminders when the task moves, drops them when time is cleared', async () => {
      const task = await createTask({
        title: 'move',
        startAt: '2026-12-10T10:00:00Z',
        reminders: [30],
      });

      await patch(task.id, { startAt: '2026-12-11T10:00:00Z' }).expect(200);
      expect(
        (await upcoming('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z')).map((r) => r.remindAt),
      ).toEqual(['2026-12-11T09:30:00.000Z']);

      const cleared = await patch(task.id, { startAt: null }).expect(200);
      expect(cleared.body.reminders).toEqual([]);
      expect(await upcoming('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z')).toEqual([]);
    });

    it('does not list reminders of completed or deleted tasks', async () => {
      const done = await createTask({ title: 'd', startAt: '2026-12-10T10:00:00Z', reminders: [0] });
      const gone = await createTask({ title: 'g', startAt: '2026-12-10T11:00:00Z', reminders: [0] });
      await patch(done.id, { completed: true }).expect(200);
      await http().delete(`/tasks/${gone.id}`).set('Authorization', auth).expect(204);

      expect(await upcoming('2026-12-10T00:00:00Z', '2026-12-11T00:00:00Z')).toEqual([]);
    });
  });

  describe('completed archive', () => {
    async function completeAt(id: string, iso: string) {
      await prisma.task.update({ where: { id }, data: { completedAt: new Date(iso) } });
    }

    it('list shows open tasks plus tasks completed after the cutoff only', async () => {
      const open = await createTask({ title: 'open' });
      const today = await createTask({ title: 'today' });
      const old = await createTask({ title: 'old' });
      await completeAt(today.id, '2026-12-04T03:00:00Z');
      await completeAt(old.id, '2026-12-03T03:00:00Z');

      const res = await http()
        .get('/tasks')
        .query({ completedAfter: '2026-12-03T15:00:00Z' }) // KST 12/4 00:00
        .set('Authorization', auth)
        .expect(200);
      expect((res.body as TaskDto[]).map((t) => t.id).sort()).toEqual([open.id, today.id].sort());
    });

    it('archive pages through older completed tasks, newest first, with search', async () => {
      const ids: string[] = [];
      for (let i = 1; i <= 5; i++) {
        const t = await createTask({ title: i % 2 ? `보고서 ${i}` : `운동 ${i}` });
        await completeAt(t.id, `2026-12-0${i}T00:00:00Z`);
        ids.push(t.id);
      }
      await createTask({ title: '미완료' });
      const before = '2026-12-04T12:00:00Z'; // 12/5 완료분은 제외

      const page1 = (
        await http()
          .get('/tasks/archive')
          .query({ before, limit: 2 })
          .set('Authorization', auth)
          .expect(200)
      ).body as Page<TaskDto>;
      expect(page1.items.map((t) => t.title)).toEqual(['운동 4', '보고서 3']);
      expect(page1.nextCursor).toBe(ids[2]);

      const page2 = (
        await http()
          .get('/tasks/archive')
          .query({ before, limit: 2, cursor: page1.nextCursor })
          .set('Authorization', auth)
          .expect(200)
      ).body as Page<TaskDto>;
      expect(page2.items.map((t) => t.title)).toEqual(['운동 2', '보고서 1']);
      expect(page2.nextCursor).toBeNull();

      const searched = (
        await http()
          .get('/tasks/archive')
          .query({ before, q: '보고서' })
          .set('Authorization', auth)
          .expect(200)
      ).body as Page<TaskDto>;
      expect(searched.items.map((t) => t.title)).toEqual(['보고서 3', '보고서 1']);
    });
  });
});
