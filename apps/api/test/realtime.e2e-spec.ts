import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { io, type Socket } from 'socket.io-client';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetDb, signup } from './utils';

describe('Realtime sync (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let url: string;
  const sockets: Socket[] = [];

  const connect = (token: string) =>
    new Promise<Socket>((resolve, reject) => {
      const socket = io(url, { auth: { token }, transports: ['websocket'], reconnection: false });
      sockets.push(socket);
      socket.on('connect', () => resolve(socket));
      socket.on('connect_error', reject);
    });

  const nextEvent = (socket: Socket, event: string, timeout = 2000) =>
    new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), timeout);
      socket.once(event, () => {
        clearTimeout(timer);
        resolve(true);
      });
    });

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    await app.listen(0);
    url = await app.getUrl();
  });

  beforeEach(() => resetDb(prisma));

  afterEach(() => {
    sockets.splice(0).forEach((s) => s.disconnect());
  });

  afterAll(() => app.close());

  it("notifies every device of the same user, but not other users", async () => {
    const me = await signup(app);
    const other = await signup(app);
    const deviceA = await connect(me.accessToken);
    const deviceB = await connect(me.accessToken);
    const stranger = await connect(other.accessToken);

    const gotA = nextEvent(deviceA, 'tasks.changed');
    const gotB = nextEvent(deviceB, 'tasks.changed');
    const gotStranger = nextEvent(stranger, 'tasks.changed', 500);

    await request(app.getHttpServer())
      .post('/tasks')
      .set('Authorization', `Bearer ${me.accessToken}`)
      .send({ kind: 'TODO', title: 'sync me' })
      .expect(201);

    expect(await gotA).toBe(true);
    expect(await gotB).toBe(true);
    expect(await gotStranger).toBe(false);
  });

  it('emits label events', async () => {
    const me = await signup(app);
    const socket = await connect(me.accessToken);
    const got = nextEvent(socket, 'categories.changed');
    await request(app.getHttpServer())
      .post('/categories')
      .set('Authorization', `Bearer ${me.accessToken}`)
      .send({ name: '새 카테고리' })
      .expect(201);
    expect(await got).toBe(true);
  });

  it('disconnects sockets with an invalid token', async () => {
    const socket = io(url, { auth: { token: 'garbage' }, transports: ['websocket'], reconnection: false });
    sockets.push(socket);
    const disconnected = await new Promise<boolean>((resolve) => {
      socket.on('disconnect', () => resolve(true));
      setTimeout(() => resolve(false), 2000);
    });
    expect(disconnected).toBe(true);
  });
});
