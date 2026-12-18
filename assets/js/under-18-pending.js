import { supabase } from "./supabase.js";

document.querySelector("#sign-out").addEventListener("click", async () => {
  await supabase.auth.signOut();
  location.replace("./index.html");
});
