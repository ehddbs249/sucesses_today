import { ApiError, useLogin, useSignup } from '@todo/api-client';
import { LOGIN_MAX_FAILURES, type LoginFailedBody, type LoginLockedBody } from '@todo/shared';
import { useState, type FormEvent } from 'react';

type Mode = 'login' | 'signup';

function errorMessage(error: unknown, mode: Mode): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      const remaining = (error.body as Partial<LoginFailedBody> | undefined)?.remainingAttempts;
      return remaining === undefined
        ? '이메일 또는 비밀번호가 올바르지 않습니다.'
        : `이메일 또는 비밀번호가 올바르지 않습니다. (남은 시도 ${remaining}회)`;
    }
    if (error.status === 429) {
      const seconds = (error.body as Partial<LoginLockedBody> | undefined)?.retryAfterSeconds ?? 0;
      return `로그인 ${LOGIN_MAX_FAILURES}회 실패로 잠겼습니다. ${Math.max(1, Math.ceil(seconds / 60))}분 후 다시 시도해주세요.`;
    }
    if (error.status === 409) return '이미 가입된 이메일입니다.';
    if (error.status === 400) {
      return mode === 'signup'
        ? '이메일 형식과 비밀번호(8자 이상)를 확인해주세요.'
        : '이메일 형식을 확인해주세요.';
    }
  }
  return '서버에 연결할 수 없습니다. API 서버가 실행 중인지 확인해주세요.';
}

export function LoginPage() {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const login = useLogin();
  const signup = useSignup();
  const mutation = mode === 'login' ? login : signup;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === 'login') {
      login.mutate({ email, password });
    } else {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      signup.mutate({ email, password, timezone });
    }
  }

  function switchMode(next: Mode) {
    setMode(next);
    login.reset();
    signup.reset();
  }

  return (
    <div className="auth-page">
      <form className="card auth-card" onSubmit={submit}>
        <h1 className="brand">Todo</h1>
        <div className="segmented">
          <button
            type="button"
            className={mode === 'login' ? 'active' : ''}
            onClick={() => switchMode('login')}
          >
            로그인
          </button>
          <button
            type="button"
            className={mode === 'signup' ? 'active' : ''}
            onClick={() => switchMode('signup')}
          >
            회원가입
          </button>
        </div>

        <label className="field">
          <span>이메일</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="field">
          <span>비밀번호{mode === 'signup' && <small className="muted"> (8자 이상)</small>}</span>
          <input
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
            minLength={mode === 'signup' ? 8 : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>

        {mutation.isError && <p className="error">{errorMessage(mutation.error, mode)}</p>}

        <button className="primary" type="submit" disabled={mutation.isPending}>
          {mode === 'login' ? '로그인' : '가입하기'}
        </button>
      </form>
    </div>
  );
}
