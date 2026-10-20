export type AdminNotice = { message: string; tone: 'success' | 'error' };
const pending: AdminNotice[] = [];
let receiver: ((notice: AdminNotice) => void) | undefined;
const storageKey = 'arena.admin.notice';

export function notifyAdmin(message: string, tone: AdminNotice['tone'] = 'success') {
 if (!message) return;
 const notice = {message, tone};
 if (receiver) receiver(notice); else pending.push(notice);
}

export function subscribeAdminNotices(callback: (notice: AdminNotice) => void) {
 receiver = callback;
 pending.splice(0).forEach(callback);
 return () => { if (receiver === callback) receiver = undefined; };
}

// Keep only a short, non-sensitive result across the verified same-origin redirect.
export function rememberAdminNotice(notice: AdminNotice, location: string) {
 try { sessionStorage.setItem(storageKey, JSON.stringify({...notice, location, at: Date.now()})); }
 catch { notifyAdmin(notice.message, notice.tone); }
}

export function consumeAdminNotice() {
 try {
  const raw = sessionStorage.getItem(storageKey); sessionStorage.removeItem(storageKey);
  if (!raw) return;
  const notice = JSON.parse(raw);
  const destination = new URL(notice.location, window.location.origin);
  if (Date.now() - notice.at > 60000 || destination.origin !== window.location.origin || destination.pathname !== window.location.pathname) return;
  if (typeof notice.message === 'string' && ['success', 'error'].includes(notice.tone)) notifyAdmin(notice.message, notice.tone);
 } catch { /* Storage may be disabled. Same-page feedback remains available. */ }
}
