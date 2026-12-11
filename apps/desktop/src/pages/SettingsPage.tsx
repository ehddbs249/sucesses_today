import { ApiError, useChangePassword, useDeleteAccount, useMe } from '@todo/api-client';
import { useState, type FormEvent } from 'react';
import { LabelManagerDialog } from '../components/LabelManagerDialog';
import {
  notificationPermission,
  notify,
  requestNotificationPermission,
  type NotifyPermission,
} from '../lib/notify';

export function SettingsPage() {
  const me = useMe();
  return (
    <div className="list-page settings">
      <h2 className="page-title">설정</h2>
      <p className="muted">{me.data?.email}</p>
      <CategorySection />
      <NotificationSection />
      <PasswordSection />
      <DeleteAccountSection />
    </div>
  );
}

function CategorySection() {
  const [open, setOpen] = useState(false);
  return (
    <section className="card settings-card">
      <h3>카테고리·태그</h3>
      <p className="muted small">카테고리 이름·색·순서를 바꾸고, 새로 만들거나 지울 수 있어요.</p>
      <div className="row">
        <button onClick={() => setOpen(true)}>관리하기</button>
      </div>
      {open && <LabelManagerDialog onClose={() => setOpen(false)} />}
    </section>
  );
}

const permissionText: Record<NotifyPermission, string> = {
  granted: '허용됨: 알림 시각에 Windows 알림이 뜹니다.',
  denied: '차단됨: 브라우저 사이트 설정에서 알림을 허용해주세요. 앱 안 알림은 계속 표시됩니다.',
  default: '아직 허용하지 않았습니다. 앱 안 알림만 표시됩니다.',
  unsupported: '이 환경은 시스템 알림을 지원하지 않습니다. 앱 안 알림만 표시됩니다.',
};

function NotificationSection() {
  const [permission, setPermission] = useState(notificationPermission);
  return (
    <section className="card settings-card">
      <h3>알림</h3>
      <p className="muted small">{permissionText[permission]}</p>
      <div className="row">
        {permission === 'default' && (
          <button
            className="primary"
            onClick={async () => setPermission(await requestNotificationPermission())}
          >
            알림 허용
          </button>
        )}
        <button onClick={() => notify('테스트 알림', '알림이 이렇게 표시됩니다.')}>
          테스트 알림 보내기
        </button>
      </div>
    </section>
  );
}

function PasswordSection() {
  const change = useChangePassword();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== confirm) return setError('새 비밀번호가 서로 다릅니다.');
    setError(null);
    change.mutate(
      { currentPassword: current, newPassword: next },
      {
        onSuccess: () => {
          setCurrent('');
          setNext('');
          setConfirm('');
        },
        onError: (err) =>
          setError(
            err instanceof ApiError && err.status === 400
              ? '현재 비밀번호가 틀렸거나 새 비밀번호가 8자 미만입니다.'
              : '변경하지 못했습니다.',
          ),
      },
    );
  }

  return (
    <form className="card settings-card" onSubmit={submit}>
      <h3>비밀번호 변경</h3>
      <p className="muted small">변경하면 다른 기기에서는 다시 로그인해야 합니다.</p>
      <label className="field">
        <span>현재 비밀번호</span>
        <input
          type="password"
          autoComplete="current-password"
          required
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
      </label>
      <label className="field">
        <span>새 비밀번호 (8자 이상)</span>
        <input
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
      </label>
      <label className="field">
        <span>새 비밀번호 확인</span>
        <input
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </label>
      {error && <p className="error small">{error}</p>}
      {change.isSuccess && <p className="success small">비밀번호를 변경했습니다.</p>}
      <div className="row">
        <button className="primary" type="submit" disabled={change.isPending}>
          변경
        </button>
      </div>
    </form>
  );
}

function DeleteAccountSection() {
  const remove = useDeleteAccount();
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    remove.mutate(password);
  }

  return (
    <form className="card settings-card danger-zone" onSubmit={submit}>
      <h3>회원 탈퇴</h3>
      <p className="muted small">
        모든 할일, 카테고리, 태그가 즉시 삭제되며 되돌릴 수 없습니다.
      </p>
      <label className="field">
        <span>비밀번호 확인</span>
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <label className="inline">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        모든 데이터가 삭제된다는 것을 이해했습니다.
      </label>
      {remove.isError && (
        <p className="error small">
          {remove.error instanceof ApiError && remove.error.status === 400
            ? '비밀번호가 틀렸습니다.'
            : '탈퇴하지 못했습니다.'}
        </p>
      )}
      <div className="row">
        <button className="danger" type="submit" disabled={!agreed || remove.isPending}>
          탈퇴하기
        </button>
      </div>
    </form>
  );
}
