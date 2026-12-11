import { useLogout, useMe, useRealtimeSync } from '@todo/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, NavLink, Outlet, Route, Routes } from 'react-router';
import { api, API_URL, useAuth } from './api';
import { ReminderScheduler } from './components/ReminderScheduler';
import { Sidebar } from './components/Sidebar';
import { Toasts } from './components/Toasts';
import { ArchivePage } from './pages/ArchivePage';
import { CalendarPage } from './pages/CalendarPage';
import { GoalsPage } from './pages/GoalsPage';
import { ListPage } from './pages/ListPage';
import { NotesPage } from './pages/NotesPage';
import { ReviewPage } from './pages/ReviewPage';
import { LoginPage } from './pages/LoginPage';
import { SettingsPage } from './pages/SettingsPage';
import { TodayPage } from './pages/TodayPage';

export function App() {
  const loggedIn = useAuth((s) => s.tokens !== null);

  return (
    <Routes>
      <Route path="/login" element={loggedIn ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route element={loggedIn ? <Layout /> : <Navigate to="/login" replace />}>
        <Route element={<WithSidebar />}>
          <Route path="list" element={<ListPage />} />
          <Route path="calendar" element={<CalendarPage />} />
        </Route>
        <Route element={<Plain />}>
          <Route index element={<TodayPage />} />
          <Route path="goals" element={<GoalsPage />} />
          <Route path="goals/:id" element={<GoalsPage />} />
          <Route path="notes" element={<NotesPage />} />
          <Route path="review" element={<ReviewPage />} />
          <Route path="archive" element={<ArchivePage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function Layout() {
  const me = useMe();
  const logout = useLogout();
  const queryClient = useQueryClient();
  const setTokens = useAuth((s) => s.setTokens);

  useRealtimeSync(true, {
    url: API_URL,
    queryClient,
    getAccessToken: () => useAuth.getState().tokens?.accessToken,
    refreshToken: () => api.auth.me(), // 401이면 클라이언트가 토큰을 갱신한다
    onAccountDeleted: () => {
      // 다른 기기에서 탈퇴한 경우
      setTokens(null);
      queryClient.clear();
    },
  });

  return (
    <div className="layout">
      <header className="topbar">
        <span className="brand">Todo</span>
        <nav className="tabs">
          <NavLink to="/" end>
            오늘
          </NavLink>
          <NavLink to="/list">할 일</NavLink>
          <NavLink to="/goals">목표</NavLink>
          <NavLink to="/review">회고</NavLink>
          <NavLink to="/notes">기록</NavLink>
          <NavLink to="/calendar">캘린더</NavLink>
          <NavLink to="/archive">완료</NavLink>
        </nav>
        <div className="account">
          <Link to="/settings" className="account-link" title="설정">
            {me.data?.email ?? '설정'}
          </Link>
          <button className="ghost" onClick={() => logout.mutate()}>
            로그아웃
          </button>
        </div>
      </header>
      <Outlet />
      <ReminderScheduler />
      <Toasts />
    </div>
  );
}

function Plain() {
  return (
    <div className="body">
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}

function WithSidebar() {
  return (
    <div className="body">
      <Sidebar />
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
