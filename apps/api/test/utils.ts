import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AuthTokensDto } from '@todo/shared';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

export async function createTestApp() {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app: INestApplication<App> = moduleRef.createNestApplication();
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}

export async function resetDb(prisma: PrismaService) {
  // User를 지우면 cascade로 나머지가 모두 지워진다. LoginThrottle은 FK가 없어 따로 비운다.
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "User", "LoginThrottle" CASCADE');
}

let seq = 0;

export async function signup(app: INestApplication<App>, email = `user${++seq}@example.com`) {
  const res = await request(app.getHttpServer())
    .post('/auth/signup')
    .send({ email, password: 'password123' })
    .expect(201);
  return res.body as AuthTokensDto;
}
