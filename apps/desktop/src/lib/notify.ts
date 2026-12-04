import { create } from 'zustand';

// TODO(tauri): 데스크톱 앱으로 감쌀 때 @tauri-apps/plugin-notification으로 교체

export type NotifyPermission = NotificationPermission | 'unsupported';

export function notificationPermission(): NotifyPermission {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotifyPermission> {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.requestPermission();
}

/** OS 알림(허용된 경우) + 앱 안 토스트를 함께 띄운다. */
export function notify(title: string, body: string) {
  useToasts.getState().push({ title, body });
  if (notificationPermission() === 'granted') {
    new Notification(title, { body, tag: `${title}-${body}` });
  }
}

export interface Toast {
  id: number;
  title: string;
  body: string;
}

interface ToastState {
  toasts: Toast[];
  push: (toast: Omit<Toast, 'id'>) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;
const TOAST_MS = 8000;

export const useToasts = create<ToastState>()((set, get) => ({
  toasts: [],
  push: (toast) => {
    const id = nextId++;
    set({ toasts: [...get().toasts, { ...toast, id }] });
    setTimeout(() => get().dismiss(id), TOAST_MS);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));
