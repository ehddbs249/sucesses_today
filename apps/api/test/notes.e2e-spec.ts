import type { INestApplication } from '@nestjs/common';
import type { CategoryDto, GoalDto, NoteDto, Page } from '@todo/shared';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetDb, signup } from './utils';

describe('Notes & category order (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let auth: string;
  let categories: CategoryDto[];

  const http = () => request(app.getHttpServer());
  const get = (path: string, token = auth) => http().get(path).set('Authorization', token);
  const post = (path: string, body: object, token = auth) =>
    http().post(path).set('Authorization', token).send(body);
  const createGoal = async (body: object) => (await post('/goals', body).expect(201)).body as GoalDto;
  const createNote = async (body: object) => (await post('/notes', body).expect(201)).body as NoteDto;
  const list = async (query = '') => (await get(`/notes${query}`).expect(200)).body as Page<NoteDto>;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  beforeEach(async () => {
    await resetDb(prisma);
    auth = `Bearer ${(await signup(app)).accessToken}`;
    categories = (await get('/categories').expect(200)).body as CategoryDto[];
  });

  afterAll(() => app.close());

  describe('category order', () => {
    it('reorders categories and appends new ones at the end', async () => {
      const ids = categories.map((c) => c.id).reverse();
      const reordered = (await http().put('/categories/order').set('Authorization', auth).send({ ids }).expect(200))
        .body as CategoryDto[];
      expect(reordered.map((c) => c.name)).toEqual(['일상', '업무', '취미', '자기계발', '건강']);

      await post('/categories', { name: '재테크' }).expect(201);
      const after = (await get('/categories').expect(200)).body as CategoryDto[];
      expect(after.at(-1)!.name).toBe('재테크');
    });

    it('requires every category exactly once', async () => {
      const ids = categories.map((c) => c.id);
      await http().put('/categories/order').set('Authorization', auth).send({ ids: ids.slice(1) }).expect(400);
      await http()
        .put('/categories/order')
        .set('Authorization', auth)
        .send({ ids: [...ids.slice(1), ids[1]] })
        .expect(400);
    });
  });

  describe('notes', () => {
    it('records notes on goals and milestones, pinned first then newest', async () => {
      const goal = await createGoal({ title: '토익 900점' });
      const milestone = (await post('/milestones', { goalId: goal.id, title: 'RC 강의' }).expect(201)).body;

      const first = await createNote({ goalId: goal.id, content: '목표를 세운 이유: 이직' });
      const lecture = await createNote({
        goalId: goal.id,
        milestoneId: milestone.id,
        title: '3강 정리',
        content: '수일치 문제는 주어부터 찾기\n- 삽입구 무시',
      });
      const pinned = await createNote({ goalId: goal.id, title: '전략', content: 'RC 먼저', pinned: true });

      expect((await list(`?goalId=${goal.id}`)).items.map((n) => n.id)).toEqual([pinned.id, lecture.id, first.id]);
      expect((await list(`?milestoneId=${milestone.id}`)).items.map((n) => n.id)).toEqual([lecture.id]);
      expect(lecture.content).toContain('\n');
    });

    it('searches and filters by category across goals', async () => {
      const health = categories.find((c) => c.name === '건강')!;
      const study = categories.find((c) => c.name === '자기계발')!;
      const diet = await createGoal({ title: '감량', categoryIds: [health.id] });
      const toeic = await createGoal({ title: '토익', categoryIds: [study.id] });
      await createNote({ goalId: diet.id, content: '오늘 5km 달림' });
      await createNote({ goalId: toeic.id, content: '단어 시험 28/30' });

      expect((await list(`?categoryId=${health.id}`)).items.map((n) => n.content)).toEqual(['오늘 5km 달림']);
      expect((await list('?q=단어')).items.map((n) => n.content)).toEqual(['단어 시험 28/30']);
    });

    it('pages through notes', async () => {
      const goal = await createGoal({ title: 'g' });
      for (let i = 0; i < 5; i++) await createNote({ goalId: goal.id, content: `기록 ${i}` });
      const page1 = await list('?limit=2');
      const page2 = await list(`?limit=2&cursor=${page1.nextCursor}`);
      const page3 = await list(`?limit=2&cursor=${page2.nextCursor}`);
      expect([...page1.items, ...page2.items, ...page3.items].map((n) => n.content)).toEqual([
        '기록 4',
        '기록 3',
        '기록 2',
        '기록 1',
        '기록 0',
      ]);
      expect(page3.nextCursor).toBeNull();
    });

    it('edits, pins and deletes notes; validates input', async () => {
      const goal = await createGoal({ title: 'g' });
      const other = await createGoal({ title: 'other' });
      const otherMilestone = (await post('/milestones', { goalId: other.id, title: 'm' }).expect(201)).body;
      const note = await createNote({ goalId: goal.id, content: '초안' });

      const edited = (
        await http()
          .patch(`/notes/${note.id}`)
          .set('Authorization', auth)
          .send({ content: '수정본', pinned: true, title: '제목' })
          .expect(200)
      ).body as NoteDto;
      expect(edited).toMatchObject({ content: '수정본', pinned: true, title: '제목' });

      await post('/notes', { goalId: goal.id, content: '   ' }).expect(400);
      await post('/notes', { goalId: goal.id, content: 'x', milestoneId: otherMilestone.id }).expect(400);

      await http().delete(`/notes/${note.id}`).set('Authorization', auth).expect(204);
      expect((await list()).items).toEqual([]);
    });

    it('keeps notes when their milestone is deleted, removes them with the goal', async () => {
      const goal = await createGoal({ title: 'g' });
      const m = (await post('/milestones', { goalId: goal.id, title: 'm' }).expect(201)).body;
      await createNote({ goalId: goal.id, milestoneId: m.id, content: '세부목표 회고' });

      await http().delete(`/milestones/${m.id}`).set('Authorization', auth).expect(204);
      expect((await list()).items).toMatchObject([{ content: '세부목표 회고', milestoneId: null }]);

      await http().delete(`/goals/${goal.id}`).set('Authorization', auth).expect(204);
      expect((await list()).items).toEqual([]);
    });

    it("hides other users' notes", async () => {
      const goal = await createGoal({ title: 'g' });
      const note = await createNote({ goalId: goal.id, content: '비밀' });
      const other = `Bearer ${(await signup(app)).accessToken}`;
      expect(((await get('/notes', other).expect(200)).body as Page<NoteDto>).items).toEqual([]);
      await post('/notes', { goalId: goal.id, content: 'x' }, other).expect(404);
      await http().patch(`/notes/${note.id}`).set('Authorization', other).send({ content: 'x' }).expect(404);
    });
  });
});
