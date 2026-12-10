// Optional multi-account persistence is disabled: refresh tokens must not be
// copied into a second, long-lived browser-storage record.
const STORAGE_KEY = "universe-saved-account-sessions-v1";
try { localStorage.removeItem(STORAGE_KEY); } catch {}
export function rememberAccount() {}
export function mountAccountSwitcher() {}
