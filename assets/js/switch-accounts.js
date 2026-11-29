import { supabase } from "./supabase.js";
import { rememberAccount } from "./account-switcher.js";

const STORAGE_KEY = "universe-saved-account-sessions-v1";
const list = document.querySelector("#saved-accounts");
const status = document.querySelector("#switch-status");
const count = document.querySelector("#account-count");

function readAccounts() {
  try {
    const items = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(items) ? items.filter(item => item?.session?.refresh_token && item?.user?.id) : [];
  } catch { return []; }
}
function initials(name) {
  return (name || "U").trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
}
function showStatus(message, error = false) {
  status.textContent = message;
  status.classList.toggle("error", error);
}
const { data: auth } = await supabase.auth.getSession();
if (!auth.session?.user) {
  location.replace("./index.html");
} else {
  const { data: profile } = await supabase.from("profiles")
    .select("full_name,matric_number,role").eq("id", auth.session.user.id).single();
  rememberAccount(auth.session, profile || {});
  const activeId = auth.session.user.id;
  const accounts = readAccounts();
  count.textContent = accounts.length + (accounts.length === 1 ? " account" : " accounts");
  list.replaceChildren();

  accounts.forEach(account => {
    const active = account.user.id === activeId;
    const card = document.createElement("article");
    card.className = "switch-account-card" + (active ? " is-current" : "");
    const avatar = document.createElement("div");
    avatar.className = "switch-account-avatar";
    avatar.textContent = initials(account.profile?.full_name || account.user.email);
    const info = document.createElement("div");
    info.className = "switch-account-info";
    const name = document.createElement("strong");
    name.textContent = account.profile?.full_name || account.user.email || "Saved account";
    const email = document.createElement("span");
    email.textContent = account.user.email || account.profile?.matric_number || "UNI-VERSE account";
    info.append(name, email);
    const action = document.createElement("div");
    action.className = "switch-account-action";
    if (active) {
      action.classList.add("current");
      action.textContent = "Currently signed in";
    } else {
      const button = document.createElement("button");
      button.className = "btn primary";
      button.type = "button";
      button.textContent = "Switch";
      button.addEventListener("click", async () => {
        button.disabled = true;
        button.textContent = "Switching…";
        showStatus("Switching to " + (account.user.email || "the selected account") + "…");
        const { data, error } = await supabase.auth.setSession({
          access_token: account.session.access_token,
          refresh_token: account.session.refresh_token
        });
        if (error || !data.session) {
          button.disabled = false;
          button.textContent = "Try again";
          showStatus("This saved session has expired. Use Add another account to sign in again.", true);
          return;
        }
        const { data: p, error: pError } = await supabase.from("profiles")
          .select("role").eq("id", data.user.id).single();
        if (pError || !p) {
          showStatus("The account was signed in, but its UNI-VERSE profile could not be loaded. Contact an administrator.", true);
          return;
        }
        location.replace(p.role === "admin" ? "./admin.html" : "./student.html");
      });
      action.append(button);
    }
    card.append(avatar, info, action);
    list.append(card);
  });
  if (!accounts.length) {
    const empty = document.createElement("div");
    empty.className = "switch-account-empty";
    empty.textContent = "No saved accounts yet. Add another account to get started.";
    list.append(empty);
  }
}
document.querySelector("#add-account").addEventListener("click", async () => {
  const { data } = await supabase.auth.getSession();
  if (data.session) {
    const { data: profile } = await supabase.from("profiles")
      .select("full_name,matric_number,role").eq("id", data.session.user.id).single();
    rememberAccount(data.session, profile || {});
  }
  location.href = "./index.html?addAccount=1";
});
document.querySelector("#back-dashboard").addEventListener("click", async event => {
  event.preventDefault();
  const { data } = await supabase.auth.getSession();
  if (!data.session) return location.replace("./index.html");
  const { data: profile } = await supabase.from("profiles")
    .select("role").eq("id", data.session.user.id).single();
  location.href = profile?.role === "admin" ? "./admin.html" : "./student.html";
});
