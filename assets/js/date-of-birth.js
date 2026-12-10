import { supabase, showMessage } from "./supabase.js";
const pendingRaw = sessionStorage.getItem("uniVersePendingRegistration");
const message = document.querySelector("#message");
const form = document.querySelector("#dob-form");
const dobInput = document.querySelector("#date-of-birth");
const guardianFields = document.querySelector("#guardian-fields");
const guardianEmail = document.querySelector("#guardian-email");
const button = document.querySelector("#continue-button");
if (!pendingRaw) location.replace("./register.html");
let pending;
try { pending = JSON.parse(pendingRaw); } catch { sessionStorage.removeItem("uniVersePendingRegistration"); location.replace("./register.html"); }
const today = new Date();
dobInput.max = [today.getFullYear(),String(today.getMonth()+1).padStart(2,"0"),String(today.getDate()).padStart(2,"0")].join("-");
function calculateAge(value) {
  const date = new Date(value + "T00:00:00");
  if (!value || Number.isNaN(date.getTime()) || date >= new Date(today.getFullYear(),today.getMonth(),today.getDate()+1)) return null;
  let age = today.getFullYear() - date.getFullYear();
  if (today.getMonth() < date.getMonth() || (today.getMonth() === date.getMonth() && today.getDate() < date.getDate())) age--;
  return age;
}
dobInput.addEventListener("change", () => {
  const age = calculateAge(dobInput.value);
  guardianFields.hidden = age === null || age >= 18;
  guardianEmail.required = age !== null && age < 18;
  showMessage(message, age === null ? "Enter a valid date of birth." : "");
});
form.addEventListener("submit", async event => {
  event.preventDefault();
  const age = calculateAge(dobInput.value);
  if (age === null) return showMessage(message,"Enter a valid date of birth.");
  const guardian = guardianEmail.value.trim().toLowerCase();
  if (age < 18 && (!guardian || guardian === pending.email.trim().toLowerCase() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guardian))) {
    guardianFields.hidden = false;
    guardianEmail.required = true;
    return showMessage(message,"Enter a valid parent or legal guardian email address different from your own.");
  }
  button.disabled = true;
  button.textContent = "Creating account…";
  showMessage(message,"Creating your account and sending the email verification code…");
  const {data,error} = await supabase.auth.signUp({
    email: pending.email,
    password: pending.password,
    options: { data: {
      full_name: pending.name,
      matric_number: pending.matric,
      department_id: pending.departmentId,
      verification_terms_accepted: true,
      date_of_birth: dobInput.value,
      guardian_email: age < 18 ? guardian : null
    }}
  });
  if (error) {
    showMessage(message,error.message || "Your account could not be created.");
    button.disabled = false;
    button.textContent = "Continue and create account";
    return;
  }
  sessionStorage.removeItem("uniVersePendingRegistration");
  sessionStorage.setItem("uniVersePendingEmail",(data.user?.email || pending.email).trim().toLowerCase());
  sessionStorage.setItem("uniVersePendingMinor",String(age < 18));
  location.assign("./verify-email.html");
});
