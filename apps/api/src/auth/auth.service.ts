import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, type LoginThrottle, type User } from '@prisma/client';
import {
  LOGIN_LOCK_MINUTES,
  LOGIN_MAX_FAILURES,
  defaultCategories,
  type AuthTokensDto,
  type ChangePasswordInput,
  type LoginFailedBody,
  type LoginInput,
  type LoginLockedBody,
  type SignupInput,
  type UserDto,
} from '@todo/shared';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import type { Env } from '../config/env';
import { EventsGateway } from '../events/events.gateway';
import { PrismaService } from '../prisma/prisma.service';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

function lockedError(lockedUntil: Date) {
  const body: LoginLockedBody = {
    message: 'Too many failed login attempts',
    retryAfterSeconds: Math.ceil((lockedUntil.getTime() - Date.now()) / 1000),
  };
  return new HttpException(body, HttpStatus.TOO_MANY_REQUESTS);
}

@Injectable()
export class AuthService {
  // 존재하지 않는 이메일로 로그인해도 비교 시간을 비슷하게 맞추기 위한 더미 해시
  private readonly dummyHash: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
    private readonly events: EventsGateway,
  ) {
    this.dummyHash = bcrypt.hashSync('dummy-password', this.bcryptRounds);
  }

  private get bcryptRounds() {
    return this.config.get('BCRYPT_ROUNDS', { infer: true });
  }

  async signup(input: SignupInput): Promise<AuthTokensDto> {
    const passwordHash = await bcrypt.hash(input.password, this.bcryptRounds);
    try {
      const user = await this.prisma.user.create({
        data: {
          email: input.email,
          passwordHash,
          timezone: input.timezone,
          categories: { create: defaultCategories.map((c, sortOrder) => ({ ...c, sortOrder })) },
        },
      });
      return this.issueTokens(user);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('Email already registered');
      }
      throw e;
    }
  }

  /**
   * 이메일별로 연속 실패 횟수를 센다. 5번 틀리면 15분간 잠그고, 잠긴 동안에는 비밀번호가 맞아도 거절한다.
   * 가입하지 않은 이메일도 똑같이 처리해 가입 여부가 드러나지 않게 한다.
   */
  async login(input: LoginInput): Promise<AuthTokensDto> {
    const now = new Date();
    const throttle = await this.prisma.loginThrottle.findUnique({ where: { email: input.email } });
    if (throttle?.lockedUntil && throttle.lockedUntil > now) throw lockedError(throttle.lockedUntil);

    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const ok = await bcrypt.compare(input.password, user?.passwordHash ?? this.dummyHash);
    if (user && ok) {
      await this.prisma.loginThrottle.deleteMany({ where: { email: input.email } });
      return this.issueTokens(user);
    }

    const failures = await this.recordLoginFailure(input.email, throttle, now);
    if (failures >= LOGIN_MAX_FAILURES) {
      const lockedUntil = new Date(now.getTime() + LOGIN_LOCK_MINUTES * MINUTE_MS);
      await this.prisma.loginThrottle.update({
        where: { email: input.email },
        data: { lockedUntil },
      });
      throw lockedError(lockedUntil);
    }
    const body: LoginFailedBody = {
      message: 'Invalid email or password',
      remainingAttempts: LOGIN_MAX_FAILURES - failures,
    };
    throw new UnauthorizedException(body);
  }

  private async recordLoginFailure(email: string, throttle: LoginThrottle | null, now: Date) {
    // 마지막 실패 후 잠금 시간만큼 지났거나 잠금이 풀렸으면 처음부터 다시 센다.
    const windowStart = new Date(now.getTime() - LOGIN_LOCK_MINUTES * MINUTE_MS);
    const stale = !throttle || throttle.updatedAt < windowStart || throttle.lockedUntil !== null;
    const row = stale
      ? await this.prisma.loginThrottle.upsert({
          where: { email },
          create: { email, failures: 1 },
          update: { failures: 1, lockedUntil: null },
        })
      : await this.prisma.loginThrottle.update({
          where: { email },
          data: { failures: { increment: 1 } },
        });
    return row.failures;
  }

  /** 비밀번호를 바꾸면 다른 기기의 로그인은 모두 끊고, 현재 기기에는 새 토큰을 준다. */
  async changePassword(userId: string, input: ChangePasswordInput): Promise<AuthTokensDto> {
    const user = await this.verifyPassword(userId, input.currentPassword);
    const passwordHash = await bcrypt.hash(input.newPassword, this.bcryptRounds);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    return this.issueTokens(user);
  }

  /** 회원 탈퇴: 사용자와 모든 데이터를 지운다. (FK cascade) */
  async deleteAccount(userId: string, password: string): Promise<void> {
    const user = await this.verifyPassword(userId, password);
    await this.prisma.$transaction([
      this.prisma.user.delete({ where: { id: userId } }),
      this.prisma.loginThrottle.deleteMany({ where: { email: user.email } }),
    ]);
    this.events.emit(userId, 'account.deleted');
  }

  // 비밀번호 확인 실패는 400으로 응답한다. 401이면 클라이언트가 토큰 만료로 오해해 갱신을 시도한다.
  private async verifyPassword(userId: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    if (!(await bcrypt.compare(password, user.passwordHash))) {
      throw new BadRequestException('Current password is incorrect');
    }
    return user;
  }

  /** refresh 토큰은 1회용이다. 이미 사용된 토큰이 다시 오면 탈취로 보고 해당 유저의 모든 토큰을 폐기한다. */
  async refresh(refreshToken: string): Promise<AuthTokensDto> {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
      include: { user: true },
    });
    if (!stored || stored.expiresAt <= new Date()) throw new UnauthorizedException();

    if (stored.revokedAt) {
      await this.revokeAllForUser(stored.userId);
      throw new UnauthorizedException();
    }

    // 동시 요청 중 하나만 회전에 성공하도록 조건부 업데이트
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) throw new UnauthorizedException();

    return this.issueTokens(stored.user);
  }

  async logout(refreshToken: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async me(userId: string): Promise<UserDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    return toUserDto(user);
  }

  private async revokeAllForUser(userId: string) {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async issueTokens(user: User): Promise<AuthTokensDto> {
    const accessToken = await this.jwt.signAsync({ sub: user.id });
    const refreshToken = randomBytes(48).toString('base64url');
    const ttlDays = this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + ttlDays * DAY_MS),
      },
    });

    return { accessToken, refreshToken, user: toUserDto(user) };
  }
}

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function toUserDto(user: User): UserDto {
  return { id: user.id, email: user.email, timezone: user.timezone };
}
