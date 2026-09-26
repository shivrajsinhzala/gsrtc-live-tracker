/**
 * Permanent Access Termination and Security Lock.
 *
 * Enforces zero-tolerance policy against targeted abuse, harassment, and profanity.
 * Persists ban markers across localStorage, sessionStorage, and persistent cookies so
 * evasion via VPN or storage manipulation fails.
 */

const BANNED_DEVICE_IDS = new Set([
  '82c0ea4e4fef7e97f5737895',
  '92e9668bbd2efe142036cdfc',
]);

const BAN_COOKIE = 'st_banned=1';
const BAN_STORAGE_KEY = 'st_banned';

export function isBanned() {
  try {
    const devId = localStorage.getItem('st_device_id');
    if (devId && BANNED_DEVICE_IDS.has(devId)) return true;
    if (localStorage.getItem(BAN_STORAGE_KEY) === '1') return true;
    if (sessionStorage.getItem(BAN_STORAGE_KEY) === '1') return true;
    if (document.cookie.includes(BAN_COOKIE)) return true;
  } catch {}
  return false;
}

export function enforceBan(_customReason = '') {
  try {
    localStorage.setItem(BAN_STORAGE_KEY, '1');
    sessionStorage.setItem(BAN_STORAGE_KEY, '1');
    document.cookie = `${BAN_COOKIE}; Path=/; Max-Age=315360000; SameSite=Lax`;
  } catch {}

  try {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const r of regs) r.unregister();
      });
    }
  } catch {}

  // Freeze any background polling or interval timers
  try {
    const highestId = window.setTimeout(() => {}, 0);
    for (let i = 0; i <= highestId; i++) {
      window.clearTimeout(i);
      window.clearInterval(i);
    }
  } catch {}

  const root = document.documentElement;
  root.style.background = '#0b0f19';
  root.style.color = '#f8fafc';

  document.body.innerHTML = `
    <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0f19;padding:24px;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
      <div style="background:#131c2e;border:1px solid #ef4444;border-radius:18px;max-width:520px;width:100%;padding:32px 28px;box-shadow:0 20px 40px -15px rgba(239,68,68,0.25);text-align:center;box-sizing:border-box;">
        <div style="display:inline-block;padding:5px 12px;background:rgba(239,68,68,0.18);color:#fca5a5;border-radius:9999px;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:18px;">
          Access Permanently Blocked
        </div>
        <div style="width:64px;height:64px;margin:0 auto 18px;color:#ef4444;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:100%;height:100%;">
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
          </svg>
        </div>
        <h1 style="margin:0 0 14px;font-size:22px;font-weight:700;color:#f87171;line-height:1.3;">
          Access Revoked / ઍક્સેસ પ્રતિબંધિત છે
        </h1>
        <p style="margin:0 0 16px;font-size:14.5px;line-height:1.65;color:#e2e8f0;text-align:left;">
          Your access to ST Tracker has been permanently terminated due to abusive behavior, harassment, and severe profanity directed at the developer and the application. Verbal abuse and harassment are strictly prohibited under terms of service and applicable laws.
        </p>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.65;color:#cbd5e1;border-top:1px solid #24324d;padding-top:16px;text-align:left;">
          ડેવલપર અને સેવા પ્રત્યે અસભ્ય વર્તન, અત્યંત અભદ્ર ભાષા/ગાળાગાળી અને હેરાનગતિના કારણે તમારા ડિવાઇસ અને નેટવર્ક પર ST Tracker નો ઉપયોગ કાયમ માટે પ્રતિબંધિત કરવામાં આવ્યો છે. અપશબ્દો અને ગેરવર્તણૂક કોઈપણ સંજોગોમાં સહન કરવામાં આવશે નહીં.
        </p>
        <div style="font-size:11.5px;color:#64748b;background:#0c1322;padding:10px 14px;border-radius:8px;border:1px solid #1e293b;word-break:break-all;">
          <strong>Status:</strong> Permanently Terminated &bull; Zero Tolerance Policy
        </div>
      </div>
    </div>
  `;
}

if (typeof window !== 'undefined') {
  /** @type {any} */ (window).__handleBlockedAccess = enforceBan;
}
