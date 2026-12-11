import type { INestApplication } from '@nestjs/common';
import type { CategoryDto, GoalDto, HabitDto, TaskDto } from '@todo/shared';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetDb, signup } from './utils';

describe('Goals & habits (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let auth: string;
  let health: CategoryDto;

  const http = () => request(app.getHttpServer());
  const get = (path: string, token = auth) => http().get(path).set('Authorization', token);
  const post = (path: string, body: object, token = auth) =>
    http().post(path).set('Authorization', token).send(body);
  const patch = (path: string, body: object) =>
    http().patch(path).set('Authorization', auth).send(body);
  const createGoal = async (body: object) => (await post('/goals', body).expect(201)).body as GoalDto;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  beforeEach(async () => {
    await resetDb(prisma);
    auth = `Bearer ${(await signup(app)).accessToken}`;
    const categories = (await get('/categories').expect(200)).body as CategoryDto[];
    health = categories.find((c) => c.name === '건강')!;
  });

  afterAll(() => app.close());

  it('creates the default categories on signup', async () => {
    const categories = (await get('/categories').expect(200)).body as CategoryDto[];
    expect(categories.map((c) => c.name)).toEqual(['건강', '자기계발', '취미', '업무', '일상']);
  });

  describe('goals', () => {
    it('creates a goal with a metric and tracks the latest value', async () => {
      const goal = await createGoal({
        categoryIds: [health.id],
        title: '내년까지 20kg 감량',
        targetDate: '2027-12-31T00:00:00.000Z',
        unit: 'kg',
        startValue: 80,
        targetValue: 60,
      });
      expect(goal).toMatchObject({ status: 'ACTIVE', currentValue: null, unit: 'kg' });

      await post(`/goals/${goal.id}/logs`, { value: 78, loggedAt: '2026-12-01T00:00:00Z' }).expect(201);
      await post(`/goals/${goal.id}/logs`, { value: 76.5 }).expect(201);
      const fetched = (await get(`/goals/${goal.id}`).expect(200)).body as GoalDto;
      expect(fetched.currentValue).toBe(76.5);

      const logs = (await get(`/goals/${goal.id}/logs`).expect(200)).body as { id: string; value: number }[];
      expect(logs.map((l) => l.value)).toEqual([78, 76.5]);

      await http().delete(`/goals/${goal.id}/logs/${logs[1]!.id}`).set('Authorization', auth).expect(204);
      expect(((await get(`/goals/${goal.id}`).expect(200)).body as GoalDto).currentValue).toBe(78);
    });

    it('validates metric pairs, also after merging on update', async () => {
      await post('/goals', { title: 'x', startValue: 80 }).expect(400);
      await post('/goals', { title: 'x', startValue: 80, targetValue: 80 }).expect(400);
      const goal = await createGoal({ title: 'x', startValue: 80, targetValue: 60 });
      await patch(`/goals/${goal.id}`, { targetValue: 80 }).expect(400);
      await patch(`/goals/${goal.id}`, { startValue: null }).expect(400);
      await patch(`/goals/${goal.id}`, { startValue: null, targetValue: null, unit: null }).expect(200);
    });

    it('rejects logs for goals without a metric', async () => {
      const goal = await createGoal({ title: '책 읽는 습관' });
      await post(`/goals/${goal.id}/logs`, { value: 1 }).expect(400);
    });

    it('marks goals achieved and filters by status', async () => {
      const goal = await createGoal({ title: 'a' });
      await createGoal({ title: 'b' });
      const achieved = (await patch(`/goals/${goal.id}`, { status: 'ACHIEVED' }).expect(200)).body as GoalDto;
      expect(achieved.achievedAt).toEqual(expect.any(String));

      const active = (await get('/goals?status=ACTIVE').expect(200)).body as GoalDto[];
      expect(active.map((g) => g.title)).toEqual(['b']);

      const reopened = (await patch(`/goals/${goal.id}`, { status: 'ACTIVE' }).expect(200)).body as GoalDto;
      expect(reopened.achievedAt).toBeNull();
    });

    it('belongs to several categories in order, and loses deleted ones', async () => {
      const categories = (await get('/categories').expect(200)).body as CategoryDto[];
      const hobby = categories.find((c) => c.name === '취미')!;
      const goal = await createGoal({ categoryIds: [hobby.id, health.id, hobby.id], title: '하프 마라톤' });
      expect(goal.categoryIds).toEqual([hobby.id, health.id]);

      const reordered = (await patch(`/goals/${goal.id}`, { categoryIds: [health.id, hobby.id] }).expect(200))
        .body as GoalDto;
      expect(reordered.categoryIds).toEqual([health.id, hobby.id]);

      await http().delete(`/categories/${health.id}`).set('Authorization', auth).expect(204);
      expect(((await get(`/goals/${goal.id}`).expect(200)).body as GoalDto).categoryIds).toEqual([hobby.id]);
    });
  });

  describe('habits', () => {
    let goalId: string;
    beforeEach(async () => {
      goalId = (await createGoal({ title: '감량' })).id;
    });

    it('validates schedules', async () => {
      await post('/habits', { goalId, title: 'x', frequency: 'WEEKDAYS' }).expect(400);
      await post('/habits', { goalId, title: 'x', frequency: 'WEEKLY' }).expect(400);
      const mwf = (
        await post('/habits', { goalId, title: '근력', frequency: 'WEEKDAYS', weekdays: [5, 1, 3, 1] }).expect(201)
      ).body as HabitDto;
      expect(mwf.weekdays).toEqual([1, 3, 5]);
      await patch(`/habits/${mwf.id}`, { frequency: 'WEEKLY' }).expect(400);
      await patch(`/habits/${mwf.id}`, { frequency: 'WEEKLY', timesPerWeek: 3 }).expect(200);
    });

    it('checks days idempotently and returns logs within the range', async () => {
      const habit = (await post('/habits', { goalId, title: '매일 뛰기', frequency: 'DAILY' }).expect(201))
        .body as HabitDto;
      const put = (date: string) =>
        http().put(`/habits/${habit.id}/logs/${date}`).set('Authorization', auth);

      await put('2026-12-03').expect(204);
      await put('2026-12-04').expect(204);
      await put('2026-12-04').expect(204); // 두 번 체크해도 하나
      await put('2026-11-01').expect(204);
      await put('2026-12-4').expect(400);

      const list = (await get('/habits?from=2026-12-01&to=2026-12-31').expect(200)).body as HabitDto[];
      expect(list[0]!.logs).toEqual(['2026-12-03', '2026-12-04']);

      await http().delete(`/habits/${habit.id}/logs/2026-12-04`).set('Authorization', auth).expect(204);
      const after = (await get(`/habits?from=2026-12-01&to=2026-12-31&goalId=${goalId}`).expect(200))
        .body as HabitDto[];
      expect(after[0]!.logs).toEqual(['2026-12-03']);
    });
  });

  describe('one-off sub-goals (todos)', () => {
    it('links todos to goals and filters by goal', async () => {
      const goal = await createGoal({ title: '감량' });
      const todo = (await post('/tasks', { kind: 'TODO', title: '헬스장 등록', goalId: goal.id }).expect(201))
        .body as TaskDto;
      expect(todo.goalId).toBe(goal.id);
      await post('/tasks', { kind: 'TODO', title: '무관한 일' }).expect(201);
      await post('/tasks', {
        kind: 'EVENT',
        title: 'x',
        startAt: '2026-12-10T01:00:00Z',
        goalId: goal.id,
      }).expect(400);

      const linked = (await get(`/tasks?goalId=${goal.id}`).expect(200)).body as TaskDto[];
      expect(linked.map((t) => t.title)).toEqual(['헬스장 등록']);

      const unlinked = (await patch(`/tasks/${todo.id}`, { goalId: null }).expect(200)).body as TaskDto;
      expect(unlinked.goalId).toBeNull();
    });

    it('deleting a goal removes its habits and sub-goal todos', async () => {
      const goal = await createGoal({ title: '감량' });
      await post('/habits', { goalId: goal.id, title: '뛰기', frequency: 'DAILY' }).expect(201);
      await post('/tasks', { kind: 'TODO', title: '헬스장 등록', goalId: goal.id }).expect(201);
      const other = (await post('/tasks', { kind: 'TODO', title: '남는 일' }).expect(201)).body as TaskDto;

      await http().delete(`/goals/${goal.id}`).set('Authorization', auth).expect(204);
      await get(`/goals/${goal.id}`).expect(404);
      expect((await get('/habits?from=2026-01-01&to=2026-12-31').expect(200)).body).toEqual([]);
      expect(((await get('/tasks').expect(200)).body as TaskDto[]).map((t) => t.id)).toEqual([other.id]);
    });
  });

  describe('milestones', () => {
    let goalId: string;
    let otherGoalId: string;
    beforeEach(async () => {
      goalId = (await createGoal({ title: '토익 900점' })).id;
      otherGoalId = (await createGoal({ title: '감량' })).id;
    });

    const createMilestone = async (body: object) =>
      (await post('/milestones', { goalId, ...body }).expect(201)).body as { id: string; completed: boolean };

    it('creates, lists (by due date), completes and edits milestones', async () => {
      const words = await createMilestone({ title: '단어 3000개', dueDate: '2027-02-28T00:00:00Z' });
      const lecture = await createMilestone({ title: 'RC 강의 완강', dueDate: '2026-12-31T00:00:00Z' });
      await createMilestone({ title: '기한 없음' });

      const list = (await get(`/milestones?goalId=${goalId}`).expect(200)).body as { id: string; title: string }[];
      expect(list.map((m) => m.title)).toEqual(['RC 강의 완강', '단어 3000개', '기한 없음']);

      const done = (await patch(`/milestones/${lecture.id}`, { completed: true }).expect(200)).body;
      expect(done).toMatchObject({ completed: true, completedAt: expect.any(String) });
      await patch(`/milestones/${words.id}`, { title: '단어 2000개', dueDate: null }).expect(200);
    });

    it('puts todos in a milestone and derives the goal from it', async () => {
      const lecture = await createMilestone({ title: 'RC 강의' });
      const todo = (await post('/tasks', { kind: 'TODO', title: '1강', milestoneId: lecture.id }).expect(201))
        .body as TaskDto;
      expect(todo).toMatchObject({ goalId, milestoneId: lecture.id });

      // 다른 목표를 주더라도 세부목표의 목표로 맞춘다
      const forced = (
        await post('/tasks', { kind: 'TODO', title: '2강', goalId: otherGoalId, milestoneId: lecture.id }).expect(201)
      ).body as TaskDto;
      expect(forced.goalId).toBe(goalId);

      // 목표를 바꾸면 이전 목표의 세부목표에서 빠진다
      const moved = (await patch(`/tasks/${todo.id}`, { goalId: otherGoalId }).expect(200)).body as TaskDto;
      expect(moved).toMatchObject({ goalId: otherGoalId, milestoneId: null });

      // 세부목표만 빼면 목표는 유지
      const detached = (await patch(`/tasks/${forced.id}`, { milestoneId: null }).expect(200)).body as TaskDto;
      expect(detached).toMatchObject({ goalId, milestoneId: null });
    });

    it('bulk-creates dated todos in one request', async () => {
      const lecture = await createMilestone({ title: 'RC 강의' });
      const items = Array.from({ length: 20 }, (_, i) => ({
        kind: 'TODO',
        title: `${i + 1}강 듣기`,
        milestoneId: lecture.id,
        dueAt: new Date(Date.UTC(2026, 11, 1 + i, 14, 59)).toISOString(),
      }));
      const created = (await post('/tasks/bulk', { items }).expect(201)).body as TaskDto[];
      expect(created).toHaveLength(20);
      expect(created.every((t) => t.milestoneId === lecture.id && t.goalId === goalId)).toBe(true);

      await post('/tasks/bulk', { items: [] }).expect(400);
      await post('/tasks/bulk', { items: [{ kind: 'EVENT', title: 'x', startAt: '2026-12-01T00:00:00Z' }] }).expect(400);
    });

    it('only lets habits join milestones of the same goal', async () => {
      const lecture = await createMilestone({ title: 'RC 강의' });
      const habit = (
        await post('/habits', { goalId, milestoneId: lecture.id, title: '복습', frequency: 'DAILY' }).expect(201)
      ).body as HabitDto;
      expect(habit.milestoneId).toBe(lecture.id);
      await post('/habits', { goalId: otherGoalId, milestoneId: lecture.id, title: 'x', frequency: 'DAILY' }).expect(400);
      await patch(`/habits/${habit.id}`, { milestoneId: null }).expect(200);
    });

    it('deleting a milestone removes its todos and habits, keeping the rest of the goal', async () => {
      const lecture = await createMilestone({ title: 'RC 강의' });
      await post('/tasks', { kind: 'TODO', title: '1강', milestoneId: lecture.id }).expect(201);
      await post('/habits', { goalId, milestoneId: lecture.id, title: '복습', frequency: 'DAILY' }).expect(201);
      const loose = (await post('/tasks', { kind: 'TODO', title: '시험 접수', goalId }).expect(201)).body as TaskDto;

      await http().delete(`/milestones/${lecture.id}`).set('Authorization', auth).expect(204);
      expect((await get(`/milestones?goalId=${goalId}`).expect(200)).body).toEqual([]);
      expect(((await get(`/tasks?goalId=${goalId}`).expect(200)).body as TaskDto[]).map((t) => t.id)).toEqual([
        loose.id,
      ]);
      expect((await get(`/habits?from=2026-01-01&to=2026-12-31&goalId=${goalId}`).expect(200)).body).toEqual([]);
    });

    it("hides other users' milestones", async () => {
      const lecture = await createMilestone({ title: 'RC 강의' });
      const other = `Bearer ${(await signup(app)).accessToken}`;
      await get(`/milestones?goalId=${goalId}`, other).expect(404);
      await post('/tasks', { kind: 'TODO', title: 'x', milestoneId: lecture.id }, other).expect(400);
    });
  });

  it("isolates other users' goals and habits", async () => {
    const goal = await createGoal({ title: '내 목표' });
    const habit = (await post('/habits', { goalId: goal.id, title: 'h', frequency: 'DAILY' }).expect(201))
      .body as HabitDto;
    const other = `Bearer ${(await signup(app)).accessToken}`;

    await get(`/goals/${goal.id}`, other).expect(404);
    expect((await get('/goals', other).expect(200)).body).toEqual([]);
    await post('/habits', { goalId: goal.id, title: 'x', frequency: 'DAILY' }, other).expect(404);
    await http().put(`/habits/${habit.id}/logs/2026-12-04`).set('Authorization', other).expect(404);
    await post('/tasks', { kind: 'TODO', title: 'x', goalId: goal.id }, other).expect(400);
    await post('/goals', { title: 'x', categoryIds: [health.id] }, other).expect(400);
  });
});
