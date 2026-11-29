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
  style.textContent = [
    ".universe-account-switch{display:flex;align-items:center;gap:11px;width:100%;margin:12px 0;padding:13px 14px;border:1px solid #e4e8f2;border-radius:13px;background:#f7f8ff;color:#26345b;text-align:left;font:inherit;font-weight:700;cursor:pointer;transition:background .18s,border-color .18s,transform .18s}",
    ".universe-account-switch:hover{background:#eef0ff;border-color:#cbd1ff;transform:translateY(-1px)}",
    ".universe-account-switch-icon{display:grid;place-items:center;width:34px;height:34px;flex:0 0 34px;border-radius:10px;background:#e7eaff;color:#5263dc;font-size:1.15rem}",
    ".universe-account-switch-copy{display:grid;gap:2px}.universe-account-switch-copy small{font-size:.72rem;font-weight:500;color:#778198}",
    ".universe-account-dialog{width:min(94vw,470px);max-width:none;max-height:min(84vh,700px);padding:0;border:1px solid #e6e9f1;border-radius:22px;background:#fff;color:#172033;box-shadow:0 28px 90px #10182835;overflow:auto}",
    ".universe-account-dialog::backdrop{background:#111827a8;backdrop-filter:blur(4px)}",
    ".universe-account-head{position:relative;padding:25px 24px 21px;background:linear-gradient(135deg,#f3f4ff 0%,#fafbff 72%);border-bottom:1px solid #edf0f6}",
    ".universe-account-kicker{margin:0 0 8px;color:#5c6be1;font-size:.68rem;font-weight:800;letter-spacing:.15em}",
    ".universe-account-head h2{margin:0 42px 6px 0;font-size:1.35rem;letter-spacing:-.035em;color:#18213b}",
    ".universe-account-head p{margin:0;color:#778198;font-size:.86rem;line-height:1.5}",
    ".universe-account-x{position:absolute;top:18px;right:18px;width:36px;height:36px;border:1px solid #e3e7f0;border-radius:11px;background:#fff;color:#566078;font-size:1.25rem;cursor:pointer}",
    ".universe-account-content{padding:20px 22px 22px}",
    ".universe-account-section-label{display:flex;justify-content:space-between;align-items:center;margin:0 0 11px;color:#69748a;font-size:.72rem;font-weight:800;letter-spacing:.09em;text-transform:uppercase}",
    ".universe-account-count{padding:4px 8px;border-radius:99px;background:#f0f2ff;color:#5969dc;font-size:.68rem;letter-spacing:0}",
    ".universe-account-list{display:grid;gap:9px}",
    ".universe-account-choice{display:flex;align-items:center;gap:12px;width:100%;min-width:0;padding:12px;border:1px solid #e8ebf2;border-radius:14px;background:#fff;color:#202a42;text-align:left;cursor:pointer;transition:border-color .18s,background .18s,box-shadow .18s}",
    ".universe-account-choice:not(:disabled):hover{border-color:#aeb8ff;background:#fafaff;box-shadow:0 5px 16px #5263dc12}",
    ".universe-account-choice:focus-visible,.universe-account-switch:focus-visible,.universe-account-dialog button:focus-visible{outline:3px solid #6575eb55;outline-offset:2px}",
    ".universe-account-choice:disabled{border-color:#dce1ff;background:#f7f8ff;cursor:default}",
    ".universe-account-avatar{display:grid;place-items:center;width:42px;height:42px;flex:0 0 42px;border-radius:13px;background:#edf0ff;color:#5263dc;font-size:1rem;font-weight:800;text-transform:uppercase}",
    ".universe-account-choice-copy{display:grid;gap:4px;min-width:0;flex:1}.universe-account-choice-copy strong{font-size:.88rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.universe-account-choice-copy small{color:#8790a2;font-size:.75rem;overflow-wrap:anywhere}",
    ".universe-account-state{flex:0 0 auto;padding:5px 8px;border-radius:99px;background:#e9f7ef;color:#218653;font-size:.67rem;font-weight:800}",
    ".universe-account-action{flex:0 0 auto;color:#5969dc;font-size:.78rem;font-weight:800}",
    ".universe-account-empty{padding:22px 14px;border:1px dashed #dce1ed;border-radius:14px;text-align:center;color:#7c879b;font-size:.84rem;line-height:1.5}",
    ".universe-account-empty strong{display:block;margin-bottom:4px;color:#34405a;font-size:.9rem}",
    ".universe-account-footer{display:grid;gap:9px;margin-top:18px;padding-top:17px;border-top:1px solid #edf0f5}",
    ".universe-account-add{width:100%;padding:12px 14px;border:0;border-radius:12px;background:#5365e8;color:#fff;font:inherit;font-size:.86rem;font-weight:750;cursor:pointer;transition:background .18s,transform .18s}",
    ".universe-account-add:hover{background:#4052d4;transform:translateY(-1px)}",
    ".universe-account-note{margin:0;text-align:center;color:#929bad;font-size:.7rem;line-height:1.45}",
    "@media(max-width:480px){.universe-account-dialog{width:calc(100vw - 24px);border-radius:19px}.universe-account-head{padding:22px 18px 18px}.universe-account-content{padding:17px 16px 18px}.universe-account-choice{padding:10px}.universe-account-avatar{width:39px;height:39px;flex-basis:39px}}",
    "@media(prefers-reduced-motion:reduce){.universe-account-switch,.universe-account-choice,.universe-account-add{transition:none}}"
  ].join("");
  document.head.append(style);

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "universe-account-switch";
  trigger.innerHTML = '<span class="universe-account-switch-icon" aria-hidden="true">⇄</span><span class="universe-account-switch-copy"><span>Switch account</span><small>Manage your saved sign-ins</small></span>';
  const signOut = drawer.querySelector(".student-drawer-signout");
  if (signOut) drawer.insertBefore(trigger, signOut);
  else drawer.append(trigger);

  const dialog = document.createElement("dialog");
  dialog.className = "universe-account-dialog";
  dialog.setAttribute("aria-labelledby", "universe-account-title");
  dialog.innerHTML = '<div class="universe-account-head"><p class="universe-account-kicker">UNI-VERSE ACCOUNT</p><h2 id="universe-account-title">Switch account</h2><p>Choose a saved sign-in to continue. You won’t need to enter your password again.</p><button type="button" class="universe-account-x" aria-label="Close account switcher">×</button></div><div class="universe-account-content"><div class="universe-account-section-label"><span>Saved accounts</span><span class="universe-account-count"></span></div><div class="universe-account-list"></div><div class="universe-account-footer"><button type="button" class="universe-account-add">＋ Add another account</button><p class="universe-account-note">Saved accounts are available on this browser only.</p></div></div>';
  document.body.append(dialog);
  const list = dialog.querySelector(".universe-account-list");
  const count = dialog.querySelector(".universe-account-count");

  function renderAccounts() {
    const accounts = readAccounts();
    list.replaceChildren();
    count.textContent = String(accounts.length);
    accounts.forEach(account => {
      const active = account.user.id === currentSession.user.id;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "universe-account-choice";
      button.disabled = active;

      const avatar = document.createElement("span");
      avatar.className = "universe-account-avatar";
      const label = account.profile.full_name || account.user.email || "Saved account";
      avatar.textContent = label.trim().charAt(0) || "U";
      avatar.setAttribute("aria-hidden", "true");

      const copy = document.createElement("span");
      copy.className = "universe-account-choice-copy";
      const name = document.createElement("strong");
      name.textContent = label;
      const detail = document.createElement("small");
      detail.textContent = account.user.email || account.profile.matric_number || "UNI-VERSE account";
      copy.append(name, detail);

      const state = document.createElement("span");
      if (active) {
        state.className = "universe-account-state";
        state.textContent = "Active";
      } else {
        state.className = "universe-account-action";
        state.textContent = "Switch";
      }
      button.append(avatar, copy, state);
      button.addEventListener("click", async () => {
        if (button.disabled) return;
        button.disabled = true;
        state.textContent = "Switching…";
        const { data, error } = await supabase.auth.setSession({
          access_token: account.session.access_token,
          refresh_token: account.session.refresh_token
        });
        if (error || !data.session) {
          button.disabled = false;
          state.textContent = "Sign in again";
          detail.textContent = "This saved session has expired.";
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
      const empty = document.createElement("div");
      empty.className = "universe-account-empty";
      empty.innerHTML = "<strong>No saved accounts yet</strong>Sign in with another account and it will appear here for quick switching.";
      list.append(empty);
    }
  }

  trigger.addEventListener("click", () => {
    renderAccounts();
    dialog.showModal();
  });
  dialog.querySelector(".universe-account-x").addEventListener("click", () => dialog.close());
  dialog.querySelector(".universe-account-add").addEventListener("click", async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) rememberAccount(data.session, currentProfile);
    location.href = "./index.html?addAccount=1";
  });
  dialog.addEventListener("click", event => {
    if (event.target === dialog) dialog.close();
  });
}
