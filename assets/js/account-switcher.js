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
  const style = document.createElement("style");
  style.textContent = `
    .universe-account-switch{width:100%;margin:10px 0;padding:12px 14px;border:1px solid var(--border,#d8deea);border-radius:12px;background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}
    .universe-account-dialog{width:min(92vw,420px);max-height:80vh;border:1px solid var(--border,#d8deea);border-radius:18px;padding:20px;background:var(--surface,#fff);color:var(--text,#172033);box-shadow:0 20px 70px #0003}
    .universe-account-dialog::backdrop{background:#10182899}
    .universe-account-dialog h2{margin:0 0 6px;font-size:1.2rem}
    .universe-account-dialog p{margin:0 0 14px;color:var(--muted,#667085);font-size:.9rem}
    .universe-account-list{display:grid;gap:8px}
    .universe-account-choice{display:flex;align-items:center;gap:10px;width:100%;padding:12px;border:1px solid var(--border,#d8deea);border-radius:12px;background:transparent;color:inherit;text-align:left;cursor:pointer}
    .universe-account-choice:disabled{opacity:.6;cursor:default}
    .universe-account-choice span{display:grid;gap:3px;min-width:0}
    .universe-account-choice small{color:var(--muted,#667085);overflow-wrap:anywhere}
    .universe-account-dialog .universe-account-actions{display:flex;justify-content:space-between;gap:10px;margin-top:16px}
    .universe-account-dialog button{font:inherit}
    .universe-account-add,.universe-account-close{padding:10px 13px;border:1px solid var(--border,#d8deea);border-radius:10px;background:transparent;color:inherit;cursor:pointer}
  `;
  document.head.append(style);

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "universe-account-switch";
  trigger.textContent = "⇄  Switch account";
  const signOut = drawer.querySelector(".student-drawer-signout");
  if (signOut) drawer.insertBefore(trigger, signOut);
  else drawer.append(trigger);

  const dialog = document.createElement("dialog");
  dialog.className = "universe-account-dialog";
  dialog.innerHTML = `
    <h2>Switch account</h2>
    <p>Select an account you've previously signed into on this browser.</p>
    <div class="universe-account-list"></div>
    <div class="universe-account-actions">
      <button type="button" class="universe-account-add">＋ Add another account</button>
      <button type="button" class="universe-account-close">Close</button>
    </div>`;
  document.body.append(dialog);
  const list = dialog.querySelector(".universe-account-list");

  function renderAccounts() {
    const accounts = readAccounts();
    list.replaceChildren();
    accounts.forEach(account => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "universe-account-choice";
      button.disabled = account.user.id === currentSession.user.id;
      const copy = document.createElement("span");
      const name = document.createElement("strong");
      name.textContent = account.profile.full_name || account.user.email || "Saved account";
      const detail = document.createElement("small");
      detail.textContent = account.user.email || account.profile.matric_number || "Account";
      copy.append(name, detail);
      const mark = document.createElement("span");
      mark.textContent = account.user.id === currentSession.user.id ? "✓" : "›";
      button.append(mark, copy);
      button.addEventListener("click", async () => {
        if (button.disabled) return;
        button.disabled = true;
        name.textContent = "Switching…";
        const { data, error } = await supabase.auth.setSession({
          access_token: account.session.access_token,
          refresh_token: account.session.refresh_token
        });
        if (error || !data.session) {
          button.disabled = false;
          name.textContent = "Session expired — sign in again";
          return;
        }
        const { data: profileData } = await supabase.from("profiles")
          .select("role").eq("id", data.user.id).single();
        const role = profileData?.role || account.profile.role || "student";
        location.replace(role === "admin" ? "./admin.html" : "./student.html");
      });
      list.append(button);
    });
    if (!accounts.length) {
      const empty = document.createElement("p");
      empty.textContent = "No saved accounts yet. Add another account to get started.";
      list.append(empty);
    }
  }

  trigger.addEventListener("click", () => {
    renderAccounts();
    dialog.showModal();
  });
  dialog.querySelector(".universe-account-close").addEventListener("click", () => dialog.close());
  dialog.querySelector(".universe-account-add").addEventListener("click", async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) rememberAccount(data.session, {});
    location.href = "./index.html?addAccount=1";
  });
  dialog.addEventListener("click", event => {
    if (event.target === dialog) dialog.close();
  });
}
