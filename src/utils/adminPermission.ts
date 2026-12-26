// SHA-256 digest of the configured Admin Permission password
const ADMIN_PERMISSION_SHA256 =
  '6e462090d66baa18557ca23bf95089cc66d04440b17f5cdaef86be4bd2dfa8e0';

export type ActivityNotificationKind = 'sms' | 'download';
export type ActivityNotificationTone =
  | 'delete'
  | 'edit'
  | 'update'
  | 'upload'
  | 'export'
  | 'download';

export interface ActivityNotification {
  id: string;
  kind: ActivityNotificationKind;
  tone: ActivityNotificationTone;
  title: string;
  message: string;
  timeLabel: string;
  createdAtMs: number;
}

export const ACTIVITY_SMS_EVENT = 'rangpur-depot-activity-sms';

export interface ActivitySmsEventDetail {
  kind?: ActivityNotificationKind;
  tone: ActivityNotificationTone;
  title: string;
  message: string;
}

export function emitActivitySms(
  tone: ActivityNotificationTone,
  title: string,
  message: string,
  kind: ActivityNotificationKind = tone === 'download' ? 'download' : 'sms'
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<ActivitySmsEventDetail>(ACTIVITY_SMS_EVENT, {
      detail: { kind, tone, title, message },
    })
  );
}

export function formatNotificationTime(ms: number = Date.now()): string {
  try {
    return new Date(ms).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyAdminPermissionPassword(input: string): Promise<boolean> {
  const trimmed = input.trim();
  if (!trimmed) return false;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hash = await sha256Hex(trimmed);
    return hash === ADMIN_PERMISSION_SHA256;
  }
  return false;
}

export function isDestructiveActionTitle(title: string): boolean {
  return /\b(delete|clear|reset|reject|remove|replace)\b/i.test(title || '');
}
