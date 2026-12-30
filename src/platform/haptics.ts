import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { save } from '../storage/store.ts';

export function buzz(kind: 'light' | 'error' | 'success'): void {
  if (!save().settings.haptics) return;
  if (!Capacitor.isNativePlatform()) {
    navigator.vibrate?.(kind === 'light' ? 8 : kind === 'error' ? [30, 40, 30] : [15, 40, 60]);
    return;
  }
  const done = kind === 'light'
    ? Haptics.impact({ style: ImpactStyle.Light })
    : Haptics.notification({ type: kind === 'error' ? NotificationType.Error : NotificationType.Success });
  done.catch(() => { /* device without a vibrator */ });
}
