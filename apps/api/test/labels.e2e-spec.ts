import type { INestApplication } from '@nestjs/common';
import type { CategoryDto, TagDto, TaskDto } from '@todo/shared';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetDb, signup } from './utils';

describe('Categories & Tags (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let auth: string;

  const http = () => request(app.getHttpServer());
  const post = async <T>(path: string, body: object, token = auth) =>
    (await http().post(path).set('Authorization', token).send(body).expect(201)).body as T;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  beforeEach(async () => {
    await resetDb(prisma);
    auth = `Bearer ${(await signup(app)).accessToken}`;
    // 가입 시 생기는 기본 카테고리를 비우고 빈 상태에서 검증한다.
    await prisma.category.deleteMany();
  });

  afterAll(() => app.close());

  it('manages categories with case-insensitive unique names', async () => {
    const work = await post<CategoryDto>('/categories', { name: '업무', color: '#0ea5e9' });
    expect(work).toMatchObject({ name: '업무', color: '#0ea5e9' });

    const life = await post<CategoryDto>('/categories', { name: 'Life' });
    expect(life.color).toBe('#4f46e5'); // 기본 색

    await http().post('/categories').set('Authorization', auth).send({ name: 'life' }).expect(409);
    await http()
      .post('/categories')
      .set('Authorization', auth)
      .send({ name: 'x', color: 'red' })
      .expect(400);

    const renamed = await http()
      .patch(`/categories/${life.id}`)
      .set('Authorization', auth)
      .send({ name: '개인', color: '#10b981' })
      .expect(200);
    expect(renamed.body).toMatchObject({ name: '개인', color: '#10b981' });

    const list = await http().get('/categories').set('Authorization', auth).expect(200);
    expect((list.body as CategoryDto[]).map((c) => c.name)).toEqual(['업무', '개인']);
  });

  it('assigns category and tags to tasks and filters by them', async () => {
    const work = await post<CategoryDto>('/categories', { name: '업무' });
    const urgent = await post<TagDto>('/tags', { name: '급함' });
    const later = await post<TagDto>('/tags', { name: '나중에' });

    const a = await post<TaskDto>('/tasks', { kind: 'TODO',
      title: 'a',
      categoryId: work.id,
      tagIds: [urgent.id, later.id, urgent.id],
    });
    expect(a.categoryId).toBe(work.id);
    expect(a.tagIds).toEqual([urgent.id, later.id].sort());

    const b = await post<TaskDto>('/tasks', { kind: 'TODO', title: 'b', tagIds: [later.id] });

    const byCategory = await http()
      .get(`/tasks?categoryId=${work.id}`)
      .set('Authorization', auth)
      .expect(200);
    expect((byCategory.body as TaskDto[]).map((t) => t.id)).toEqual([a.id]);

    const byTag = await http().get(`/tasks?tagId=${later.id}`).set('Authorization', auth).expect(200);
    expect((byTag.body as TaskDto[]).map((t) => t.id).sort()).toEqual([a.id, b.id].sort());

    // 태그 교체와 카테고리 해제
    const updated = await http()
      .patch(`/tasks/${a.id}`)
      .set('Authorization', auth)
      .send({ categoryId: null, tagIds: [later.id] })
      .expect(200);
    expect(updated.body).toMatchObject({ categoryId: null, tagIds: [later.id] });

    // tagIds를 보내지 않으면 기존 태그 유지
    const untouched = await http()
      .patch(`/tasks/${a.id}`)
      .set('Authorization', auth)
      .send({ title: 'a2' })
      .expect(200);
    expect(untouched.body.tagIds).toEqual([later.id]);
  });

  it('deleting a category or tag detaches it from tasks', async () => {
    const work = await post<CategoryDto>('/categories', { name: '업무' });
    const urgent = await post<TagDto>('/tags', { name: '급함' });
    const task = await post<TaskDto>('/tasks', { kind: 'TODO',
      title: 't',
      categoryId: work.id,
      tagIds: [urgent.id],
    });

    await http().delete(`/categories/${work.id}`).set('Authorization', auth).expect(204);
    await http().delete(`/tags/${urgent.id}`).set('Authorization', auth).expect(204);
    await http().delete(`/tags/${urgent.id}`).set('Authorization', auth).expect(404);

    const after = await http().get(`/tasks/${task.id}`).set('Authorization', auth).expect(200);
    expect(after.body).toMatchObject({ categoryId: null, tagIds: [] });

    // 삭제된 이름은 다시 쓸 수 있고, 삭제된 라벨은 연결할 수 없다
    await post('/categories', { name: '업무' });
    await http()
      .post('/tasks')
      .set('Authorization', auth)
      .send({ kind: 'TODO', title: 'x', categoryId: work.id })
      .expect(400);
  });

  it("cannot see or use other users' labels", async () => {
    const mine = await post<CategoryDto>('/categories', { name: '내 것' });
    const myTag = await post<TagDto>('/tags', { name: '내 태그' });
    const other = `Bearer ${(await signup(app)).accessToken}`;

    const list = await http().get('/categories').set('Authorization', other).expect(200);
    expect((list.body as CategoryDto[]).map((c) => c.id)).not.toContain(mine.id);
    await http()
      .patch(`/categories/${mine.id}`)
      .set('Authorization', other)
      .send({ name: 'hack' })
      .expect(404);
    await http()
      .post('/tasks')
      .set('Authorization', other)
      .send({ kind: 'TODO', title: 'x', categoryId: mine.id })
      .expect(400);
    await http()
      .post('/tasks')
      .set('Authorization', other)
      .send({ kind: 'TODO', title: 'x', tagIds: [myTag.id] })
      .expect(400);
  });
});
