import { z } from 'zod';

const email = z.string().trim().toLowerCase().email().max(254);

// bcrypt는 72바이트 이후를 무시하므로 상한을 둔다.
export const signupSchema = z.object({
  email,
  password: z.string().min(8).max(72),
  timezone: z.string().min(1).max(64).optional(),
});
export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(72),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1).max(512),
});
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(72),
  newPassword: z.string().min(8).max(72),
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const deleteAccountSchema = z.object({
  password: z.string().min(1).max(72),
});
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;

/** 로그인 연속 실패 허용 횟수와 잠금 시간 */
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_LOCK_MINUTES = 15;

/** 401 응답 본문: 남은 시도 횟수 */
export interface LoginFailedBody {
  message: string;
  remainingAttempts: number;
}

/** 429 응답 본문: 잠금 해제까지 남은 시간 */
export interface LoginLockedBody {
  message: string;
  retryAfterSeconds: number;
}

export interface UserDto {
  id: string;
  email: string;
  timezone: string;
}

export interface AuthTokensDto {
  accessToken: string;
  refreshToken: string;
  user: UserDto;
}
