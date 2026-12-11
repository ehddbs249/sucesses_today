import { isTauri } from '@tauri-apps/api/core';
import * as tauriNotification from '@tauri-apps/plugin-notification';
import { create } from 'zustand';

// 브라우저에서는 Web Notification API, Tauri 앱 안에서는 OS 알림 플러그인을 쓴다.

export type NotifyPermission = NotificationPermission | 'unsupported';

const inTauri = isTauri();

// Tauri 플러그인의 권한 확인은 비동기라서, 동기 조회용으로 마지막 값을 기억해 둔다.
let tauriPermission: NotifyPermission = 'default';
if (inTauri) {
  void tauriNotification
    .isPermissionGranted()
    .then((granted) => {
      if (granted) tauriPermission = 'granted';
    })
    .catch(() => {
      tauriPermission = 'unsupported';
    });
}

export function notificationPermission(): NotifyPermission {
  if (inTauri) return tauriPermission;
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotifyPermission> {
  if (inTauri) {
    tauriPermission = (await tauriNotification.isPermissionGranted())
      ? 'granted'
      : await tauriNotification.requestPermission();
    return tauriPermission;
  }
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.requestPermission();
}

/** OS 알림(허용된 경우) + 앱 안 토스트를 함께 띄운다. */
export function notify(title: string, body: string) {
  useToasts.getState().push({ title, body });
  if (notificationPermission() !== 'granted') return;
  if (inTauri) {
    tauriNotification.sendNotification({ title, body });
  } else {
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
