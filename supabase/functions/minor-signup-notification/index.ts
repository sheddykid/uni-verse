import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@^9";

const allowedOrigins = new Set(["https://uni-verse.site","https://uni-verse-sheddykid.vercel.app","https://uni-verse-rho-one.vercel.app"]);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "https://uni-verse.site",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
});
const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

Deno.serve(async (req: Request) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers });
  try {
    const bearer = req.headers.get("Authorization") || "";
    const token = bearer.startsWith("Bearer ") ? bearer.slice(7) : "";
    if (!token) return Response.json({ error: "Authentication required." }, { status: 401, headers });
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user) return Response.json({ error: "Authentication required." }, { status: 401, headers });

    const { data: profile, error } = await service.from("profiles")
      .select("id,full_name,matric_number,date_of_birth,guardian_email,guardian_consent_status,minor_admin_notified_at")
      .eq("id", user.id).maybeSingle();
    if (error || !profile) return Response.json({ error: "Account profile not found." }, { status: 404, headers });
    if (!profile.date_of_birth || profile.guardian_consent_status !== "awaiting_admin") {
      return Response.json({ success: true, notApplicable: true }, { status: 200, headers });
    }
    if (profile.minor_admin_notified_at) return Response.json({ success: true, duplicateSuppressed: true }, { status: 200, headers });

    const smtpUser = Deno.env.get("SMTP_USERNAME");
    const smtpPassword = Deno.env.get("SMTP_PASSWORD");
    if (!smtpUser || !smtpPassword) {
      console.error("Under-18 administrator notification SMTP secrets are not configured.");
      return Response.json({ error: "Administrator email notification is not configured. The account is still visible in the admin dashboard." }, { status: 503, headers });
    }
    const transport = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: smtpUser, pass: smtpPassword } });
    await transport.sendMail({
      from: smtpUser,
      to: "babularbossman@gmail.com",
      subject: "Action required: UNI-VERSE under-18 registration",
      text: [
        "A student under 18 has verified their UNI-VERSE email address.",
        "",
        "Student: " + (profile.full_name || "Name unavailable"),
        "Matriculation number: " + (profile.matric_number || "Unavailable"),
        "Student email: " + (user.email || "Unavailable"),
        "Parent/guardian email: " + (profile.guardian_email || "Not provided"),
        "",
        "Open the administrator page to send a guardian consent request:",
        "https://uni-verse.site/admin-under-18.html"
      ].join("\n")
    });
    const { error: updateError } = await service.from("profiles")
      .update({ minor_admin_notified_at: new Date().toISOString() }).eq("id", user.id);
    if (updateError) console.error("Could not record administrator notification timestamp:", updateError.message);
    return Response.json({ success: true }, { status: 200, headers });
  } catch (error) {
    console.error("Under-18 administrator notification failed:", error?.message || error);
    return Response.json({ error: "Could not notify the administrator. The account remains visible in the admin dashboard." }, { status: 500, headers });
  }
});