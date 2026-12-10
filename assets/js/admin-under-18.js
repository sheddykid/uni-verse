import {supabase,requireProfile,showMessage} from "./supabase.js";
const session=await requireProfile();
if(session && session.profile.role!=="admin"){location.replace("./student.html");}
else if(session) {
 const list=document.querySelector("#minor-list"),message=document.querySelector("#minor-message");
 document.querySelector("#user-label").textContent=session.profile.full_name||session.user.email||"Administrator";
 const escape=value=>String(value??"—").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
 async function load(){
  list.innerHTML='<p class="muted">Loading accounts…</p>';
  const {data,error}=await supabase.from("profiles").select("id,full_name,matric_number,date_of_birth,guardian_email,guardian_consent_status,guardian_consent_requested_at,guardian_consent_received_at,is_verified").not("guardian_consent_status","eq","not_required").order("created_at",{ascending:false});
  if(error){list.textContent="Could not load under-18 accounts: "+error.message;return;}
  if(!data?.length){list.innerHTML='<p class="muted">No under-18 accounts have been registered.</p>';return;}
  list.replaceChildren();
  data.forEach(profile=>{
   const card=document.createElement("article");card.className="minor-account-card";
   const status=profile.guardian_consent_status;
   const dob=profile.date_of_birth?new Date(profile.date_of_birth+"T00:00:00").toLocaleDateString("en-NG",{dateStyle:"long"}):"Not recorded";
   const requested=profile.guardian_consent_requested_at?new Date(profile.guardian_consent_requested_at).toLocaleString("en-NG"):"Not sent";
   const received=profile.guardian_consent_received_at?new Date(profile.guardian_consent_received_at).toLocaleString("en-NG"):"";
   card.innerHTML='<div class="minor-account-heading"><div><h2>'+escape(profile.full_name)+'</h2><p class="muted">'+escape(profile.matric_number)+'</p></div><span class="minor-status">'+escape(status.replaceAll("_"," "))+'</span></div><dl><div><dt>Date of birth</dt><dd>'+escape(dob)+'</dd></div><div><dt>Guardian email</dt><dd>'+escape(profile.guardian_email)+'</dd></div><div><dt>Student verification</dt><dd>'+(profile.is_verified?'Verified':'Not yet verified')+'</dd></div><div><dt>Consent request</dt><dd>'+escape(requested)+'</dd></div>'+(received?'<div><dt>Consent recorded</dt><dd>'+escape(received)+'</dd></div>':'')+'</dl><div class="minor-account-actions"><button class="btn primary send-guardian" type="button">Send guardian request</button>'+(status!=="received"?'<button class="btn secondary mark-consent" type="button">Mark consent received</button>':'')+'</div>';
   const send=card.querySelector(".send-guardian");
   if(send)send.addEventListener("click",async()=>{
    if(!profile.guardian_email)return showMessage(message,"No guardian email is saved for this account.");
    send.disabled=true;send.textContent="Sending…";
    const {data,error}=await supabase.functions.invoke("send-guardian-consent",{body:{userId:profile.id}});
    if(error){showMessage(message,error.message||"Could not send the guardian request.");send.disabled=false;send.textContent="Send guardian request";return;}
    showMessage(message,"Guardian consent request sent to "+profile.guardian_email+".",true);await load();
   });
   const mark=card.querySelector(".mark-consent");
   if(mark)mark.addEventListener("click",async()=>{
    if(!confirm("Confirm that a parent or legal guardian has provided consent for this student?"))return;
    mark.disabled=true;mark.textContent="Saving…";
    const {error}=await supabase.from("profiles").update({guardian_consent_status:"received",guardian_consent_received_at:new Date().toISOString()}).eq("id",profile.id);
    if(error){showMessage(message,"Could not record consent: "+error.message);mark.disabled=false;mark.textContent="Mark consent received";return;}
    showMessage(message,"Guardian consent recorded. The student can now submit their university ID for administrator verification.",true);await load();
   });
   list.append(card);
  });
 }
 await load();
}