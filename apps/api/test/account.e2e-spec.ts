import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetDb, signup } from './utils';

describe('Account security (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const login = (email: string, password: string) =>
    http().post('/auth/login').send({ email, password });

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  beforeEach(() => resetDb(prisma));

  afterAll(() => app.close());

  describe('login throttling', () => {
    it('counts down remaining attempts and locks after 5 failures', async () => {
      await signup(app, 'lock@example.com');

      for (let remaining = 4; remaining >= 1; remaining--) {
        const res = await login('lock@example.com', 'wrong-password').expect(401);
        expect(res.body.remainingAttempts).toBe(remaining);
      }
      const locked = await login('lock@example.com', 'wrong-password').expect(429);
      expect(locked.body.retryAfterSeconds).toBeGreaterThan(14 * 60);

      // 잠긴 동안에는 맞는 비밀번호도 거절
      await login('lock@example.com', 'password123').expect(429);
    });

    it('unlocks after the lock expires and starts counting again', async () => {
      await signup(app, 'expire@example.com');
      for (let i = 0; i < 5; i++) await login('expire@example.com', 'wrong-password');

      await prisma.loginThrottle.update({
        where: { email: 'expire@example.com' },
        data: { lockedUntil: new Date(Date.now() - 1000) },
      });

      const res = await login('expire@example.com', 'wrong-password').expect(401);
      expect(res.body.remainingAttempts).toBe(4);
      await login('expire@example.com', 'password123').expect(200);
    });

    it('resets the counter after a successful login', async () => {
      await signup(app, 'reset@example.com');
      await login('reset@example.com', 'wrong-password').expect(401);
      await login('reset@example.com', 'wrong-password').expect(401);
      await login('reset@example.com', 'password123').expect(200);

      const res = await login('reset@example.com', 'wrong-password').expect(401);
      expect(res.body.remainingAttempts).toBe(4);
    });

    it('treats unknown emails the same way (no account enumeration)', async () => {
      const res = await login('ghost@example.com', 'whatever').expect(401);
      expect(res.body).toEqual({ message: 'Invalid email or password', remainingAttempts: 4 });
    });
  });

  describe('password change', () => {
    it('requires the current password, then signs out other devices', async () => {
      const deviceA = await signup(app, 'pw@example.com');
      const deviceB = (await login('pw@example.com', 'password123').expect(200)).body;

      await http()
        .post('/auth/password')
        .set('Authorization', `Bearer ${deviceA.accessToken}`)
        .send({ currentPassword: 'nope', newPassword: 'new-password-1' })
        .expect(400);
      await http()
        .post('/auth/password')
        .set('Authorization', `Bearer ${deviceA.accessToken}`)
        .send({ currentPassword: 'password123', newPassword: 'short' })
        .expect(400);

      const changed = await http()
        .post('/auth/password')
        .set('Authorization', `Bearer ${deviceA.accessToken}`)
        .send({ currentPassword: 'password123', newPassword: 'new-password-1' })
        .expect(200);

      // 현재 기기는 새 토큰으로 계속 사용, 다른 기기는 refresh 불가
      await http().post('/auth/refresh').send({ refreshToken: changed.body.refreshToken }).expect(200);
      await http().post('/auth/refresh').send({ refreshToken: deviceB.refreshToken }).expect(401);

      await login('pw@example.com', 'password123').expect(401);
      await login('pw@example.com', 'new-password-1').expect(200);
    });
  });

  describe('account deletion', () => {
    it('deletes the user and all their data after password confirmation', async () => {
      const { accessToken, refreshToken } = await signup(app, 'bye@example.com');
      const auth = `Bearer ${accessToken}`;
      await http().post('/tasks').set('Authorization', auth).send({ kind: 'TODO', title: 't' }).expect(201);
      await http().post('/categories').set('Authorization', auth).send({ name: 'c' }).expect(201);

      await http()
        .post('/auth/delete-account')
        .set('Authorization', auth)
        .send({ password: 'wrong' })
        .expect(400);
      await http()
        .post('/auth/delete-account')
        .set('Authorization', auth)
        .send({ password: 'password123' })
        .expect(204);

      expect(await prisma.user.count()).toBe(0);
      expect(await prisma.task.count()).toBe(0);
      expect(await prisma.category.count()).toBe(0);
      await http().post('/auth/refresh').send({ refreshToken }).expect(401);
      await login('bye@example.com', 'password123').expect(401);

      // 같은 이메일로 다시 가입 가능
      await signup(app, 'bye@example.com');
    });
  });
});
