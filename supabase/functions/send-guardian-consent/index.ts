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
    const { data: adminProfile } = await service.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (adminProfile?.role !== "admin") return Response.json({ error: "Administrator access required." }, { status: 403, headers });

    const body = await req.json();
    const userId = typeof body.userId === "string" ? body.userId : "";
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return Response.json({ error: "A valid student account is required." }, { status: 400, headers });
    const { data: student, error } = await service.from("profiles")
      .select("id,full_name,matric_number,date_of_birth,guardian_email,guardian_consent_status")
      .eq("id", userId).maybeSingle();
    if (error || !student) return Response.json({ error: "Under-18 account not found." }, { status: 404, headers });
    if (!student.date_of_birth || !student.guardian_email || !["awaiting_admin","requested"].includes(student.guardian_consent_status)) {
      return Response.json({ error: "This account is not awaiting a guardian consent request." }, { status: 409, headers });
    }
    const smtpUser = Deno.env.get("SMTP_USERNAME");
    const smtpPassword = Deno.env.get("SMTP_PASSWORD");
    if (!smtpUser || !smtpPassword) return Response.json({ error: "Guardian email service is not configured." }, { status: 503, headers });

    const transport = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: smtpUser, pass: smtpPassword } });
    await transport.sendMail({
      from: smtpUser,
      to: student.guardian_email,
      replyTo: "babularbossman@gmail.com",
      subject: "Parent/guardian consent requested for UNI-VERSE account",
      text: [
        "Hello Parent or Legal Guardian,",
        "",
        student.full_name + " has registered for UNI-VERSE, an independent student learning platform.",
        "The student indicated that they are under 18 and provided your email address.",
        "",
        "Please reply to this email to confirm whether you consent to the student's use of UNI-VERSE and the processing of the information described in the Privacy Policy.",
        "You can review the platform policies at https://uni-verse.site/additional-resources.html.",
        "",
        "If you are not this student's parent or legal guardian, or you did not expect this request, please reply and let us know.",
        "",
        "Regards,",
        "UNI-VERSE Administrator",
        "babularbossman@gmail.com"
      ].join("\n")
    });
    const { error: updateError } = await service.from("profiles").update({
      guardian_consent_status: "requested",
      guardian_consent_requested_at: new Date().toISOString()
    }).eq("id", userId);
    if (updateError) {
      console.error("Guardian email sent but status update failed:", updateError.message);
      return Response.json({ error: "The email was sent, but its status could not be updated. Refresh the page before retrying." }, { status: 500, headers });
    }
    return Response.json({ success: true }, { status: 200, headers });
  } catch (error) {
    console.error("Guardian consent email failed:", error?.message || error);
    return Response.json({ error: "Could not send the guardian consent email." }, { status: 500, headers });
  }
});