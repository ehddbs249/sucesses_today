import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetDb, signup } from './utils';

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  beforeEach(() => resetDb(prisma));

  afterAll(() => app.close());

  it('signs up, normalizes email and never returns the password hash', async () => {
    const res = await http()
      .post('/auth/signup')
      .send({ email: '  Me@Example.com ', password: 'password123' })
      .expect(201);

    expect(res.body.user).toEqual({
      id: expect.any(String),
      email: 'me@example.com',
      timezone: 'Asia/Seoul',
    });
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.refreshToken).toEqual(expect.any(String));
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('rejects invalid signup input', async () => {
    const res = await http()
      .post('/auth/signup')
      .send({ email: 'not-an-email', password: 'short' })
      .expect(400);
    expect(res.body.errors.fieldErrors).toHaveProperty('email');
    expect(res.body.errors.fieldErrors).toHaveProperty('password');
  });

  it('rejects duplicate email', async () => {
    await signup(app, 'dup@example.com');
    await http()
      .post('/auth/signup')
      .send({ email: 'dup@example.com', password: 'password123' })
      .expect(409);
  });

  it('logs in with correct password only', async () => {
    await signup(app, 'login@example.com');
    await http()
      .post('/auth/login')
      .send({ email: 'login@example.com', password: 'wrong-password' })
      .expect(401);
    await http()
      .post('/auth/login')
      .send({ email: 'nobody@example.com', password: 'password123' })
      .expect(401);
    const res = await http()
      .post('/auth/login')
      .send({ email: 'login@example.com', password: 'password123' })
      .expect(200);
    expect(res.body.user.email).toBe('login@example.com');
  });

  it('protects routes and returns the current user', async () => {
    await http().get('/auth/me').expect(401);
    await http().get('/auth/me').set('Authorization', 'Bearer garbage').expect(401);

    const { accessToken, user } = await signup(app);
    const res = await http().get('/auth/me').set('Authorization', `Bearer ${accessToken}`).expect(200);
    expect(res.body).toEqual(user);
  });

  it('rotates refresh tokens and revokes everything on reuse', async () => {
    const { refreshToken: first } = await signup(app);

    const rotated = await http().post('/auth/refresh').send({ refreshToken: first }).expect(200);
    const second = rotated.body.refreshToken as string;
    expect(second).not.toBe(first);

    // 이미 사용된 토큰 재사용 → 탈취로 간주
    await http().post('/auth/refresh').send({ refreshToken: first }).expect(401);
    // 그 결과 정상 토큰도 폐기됨
    await http().post('/auth/refresh').send({ refreshToken: second }).expect(401);
  });

  it('logout revokes the refresh token', async () => {
    const { refreshToken } = await signup(app);
    await http().post('/auth/logout').send({ refreshToken }).expect(204);
    await http().post('/auth/refresh').send({ refreshToken }).expect(401);
  });

  it('health endpoint is public', async () => {
    await http().get('/health').expect(200, { status: 'ok' });
  });
});
