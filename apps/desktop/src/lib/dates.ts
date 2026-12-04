// <input type="date|datetime-local"> 값은 로컬 시간 문자열이므로 ISO(UTC)와 변환이 필요하다.
// 종일 일정의 endAt은 FullCalendar·iCalendar와 같이 "다음 날 0시"(배타적)로 저장한다.

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toDateTimeInput(d: Date): string {
  return `${toDateInput(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 'YYYY-MM-DD' → 로컬 자정. (new Date('YYYY-MM-DD')는 UTC로 해석되므로 쓰지 않는다) */
export function fromDateInput(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

/** 'YYYY-MM-DDTHH:mm' → 로컬 시각 */
export function fromDateTimeInput(value: string): Date {
  return new Date(value);
}

export function addDays(d: Date, days: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + days);
  return next;
}

const dateFmt = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric', weekday: 'short' });
const timeFmt = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' });

export function formatDate(iso: string) {
  return dateFmt.format(new Date(iso));
}

export function formatDateTime(iso: string) {
  const d = new Date(iso);
  return `${dateFmt.format(d)} ${timeFmt.format(d)}`;
}

export function formatTime(iso: string) {
  return timeFmt.format(new Date(iso));
}
