# Todo — 크로스플랫폼 일정관리 앱

Windows · macOS · iPhone에서 같은 일정을 동기화하는 일정관리 앱 (TypeScript 모노레포).

| 경로 | 설명 | 상태 |
| --- | --- | --- |
| `apps/api` | NestJS + Prisma + PostgreSQL API, socket.io 실시간 이벤트 | 완료 |
| `packages/shared` | FE/BE 공용 zod 스키마·타입 | 사용 중 |
| `packages/api-client` | API 클라이언트(토큰 자동 갱신), TanStack Query 훅, 실시간 동기화 | 사용 중 |
| `apps/desktop` | React + Vite 화면, Tauri 2로 Windows/macOS 앱 | macOS 앱 빌드 확인 |
| `apps/mobile` | Expo (iPhone) | 예정 |

## 기능

- 일정과 할 일을 구분
  - 일정: 시작/종료(또는 종일), 알림. 시간이 지나면 끝나므로 완료 체크 없음
  - 할 일: 마감(선택), 우선순위, 완료 체크. 알림 없음
- 오늘(첫 화면): 일정은 24시간 원형 시계와 타임라인, 할 일은 체크리스트(밀린 할 일 포함)와 빠른 입력
- 캘린더(월/주/일, 드래그 이동): 일정과 할 일 마감을 함께 표시
- 카테고리(색상)·태그, 사이드바 필터, 검색
- 알림: 시작(없으면 마감) 기준 정시·5분·10분·30분·1시간·1일 전. 앱 안 토스트 + 시스템 알림
- 완료 관리: 오늘 완료한 것은 목록에, 하루가 지나면 "완료" 탭(보관함)으로 이동
- 기기 간 실시간 동기화 (WebSocket)
- 계정: 로그인 5회 실패 시 15분 잠금, 비밀번호 변경(다른 기기 로그아웃), 회원 탈퇴

## 시작하기

필요: Node 20+, pnpm (`npm i -g pnpm`)

```bash
pnpm install
cp apps/api/.env.example apps/api/.env

# Postgres 실행 (둘 중 하나)
pnpm db                   # Docker 없이: embedded-postgres (별도 터미널에서 계속 실행)
docker compose up -d      # Docker가 있다면

pnpm --filter @todo/api migrate   # DB 마이그레이션
pnpm dev                          # API: http://localhost:3000, 앱: http://localhost:1420
```

### 데스크톱 앱 (Tauri)

필요: Rust (`curl https://sh.rustup.rs -sSf | sh`), macOS는 Xcode Command Line Tools

```bash
cd apps/desktop
pnpm app          # 개발 모드 창 (vite dev 서버를 함께 띄움. 이미 1420 포트가 사용 중이면 먼저 끌 것)
pnpm app:build    # 설치 파일: src-tauri/target/release/bundle/ (macOS: .app, .dmg)
```

API 주소는 빌드 시 `VITE_API_URL`로 정합니다 (기본값 `http://localhost:3000`). 시스템 알림은 Tauri 앱에서는 OS 알림 플러그인, 브라우저에서는 Web Notification을 씁니다.

## 테스트

```bash
pnpm test:e2e     # API e2e. DB(todo_test)가 실행 중이어야 함
pnpm test         # 단위 테스트
pnpm lint
pnpm typecheck
```

GitHub에 push하면 `.github/workflows/ci.yml`이 Postgres 컨테이너를 띄워 위 검사를 모두 실행합니다.

## API

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| POST | `/auth/signup` · `/auth/login` | access 토큰(15분) + refresh 토큰 발급. 로그인 5회 실패 시 429 |
| POST | `/auth/refresh` | refresh 토큰 회전. 재사용이 감지되면 모든 세션 폐기 |
| POST | `/auth/logout` | refresh 토큰 폐기 |
| GET | `/auth/me` | 현재 사용자 |
| POST | `/auth/password` | 비밀번호 변경. 다른 기기의 세션 폐기 |
| POST | `/auth/delete-account` | 회원 탈퇴 (비밀번호 확인) |
| GET | `/tasks?from=&to=&completed=&completedAfter=&categoryId=&tagId=` | 목록. `from`/`to`로 캘린더 범위 조회 |
| GET | `/tasks/archive?before=&q=&cursor=&limit=` | 지난 완료 할일 (커서 페이지) |
| GET/PATCH/DELETE | `/tasks/:id` | 단건 조회·수정·삭제 (소프트 삭제) |
| POST | `/tasks` | 생성. `categoryId`, `tagIds`, `reminders`(분 전 목록) |
| GET | `/reminders?from=&to=` | 해당 구간에 울릴 알림 |
| GET/POST | `/categories` · `/tags` | 목록·생성 (이름은 대소문자 무시하고 중복 불가) |
| PATCH/DELETE | `/categories/:id` · `/tags/:id` | 수정·삭제. 삭제하면 할일에서 자동으로 해제 |

인증이 필요한 요청에는 `Authorization: Bearer <accessToken>` 헤더를 보냅니다.

실시간 이벤트(socket.io): 접속 시 `auth: { token }`으로 인증하고, `tasks.changed` · `categories.changed` · `tags.changed` · `account.deleted`를 받습니다.
