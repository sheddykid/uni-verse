import { supabase } from "./supabase.js";

const STORAGE_KEY = "universe-saved-account-sessions-v1";

function readAccounts() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(value) ? value.filter(item => item?.session?.refresh_token && item?.user?.id) : [];
  } catch { return []; }
}

function writeAccounts(accounts) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts)); }
  catch (error) { console.warn("Could not save account list in this browser.", error); }
}

export function rememberAccount(session, profile = {}) {
  if (!session?.user?.id || !session?.refresh_token) return;
  const existing = readAccounts().find(item => item.user.id === session.user.id);
  const accounts = readAccounts().filter(item => item.user.id !== session.user.id);
  accounts.unshift({
    user: { id: session.user.id, email: session.user.email || "" },
    profile: {
      full_name: profile.full_name || existing?.profile?.full_name || "",
      matric_number: profile.matric_number || existing?.profile?.matric_number || "",
      role: profile.role || existing?.profile?.role || "student"
    },
    session,
    saved_at: new Date().toISOString()
  });
  writeAccounts(accounts.slice(0, 8));
}

export function mountAccountSwitcher(drawer, currentSession, currentProfile = {}) {
  if (!drawer || !currentSession?.user) return;
  rememberAccount(currentSession, currentProfile);
  const link = document.createElement("a");
  link.className = "student-drawer-link universe-switch-account-link";
  link.href = "./switch-accounts.html";
  const icon = document.createElement("span");
  icon.className = "student-drawer-link-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "⇄";
  const label = document.createElement("span");
  label.textContent = "Switch accounts";
  link.append(icon, label);
  const signOut = drawer.querySelector(".student-drawer-signout");
  if (signOut) drawer.insertBefore(link, signOut);
  else drawer.append(link);
}
