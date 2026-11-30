import { supabase, requireProfile, signOut } from "./supabase.js";

const $ = selector => document.querySelector(selector);
$("#logout")?.addEventListener("click", signOut);

if (location.hostname.endsWith("github.io")) {
  $("#github-pages-notice").hidden = false;
  $(".summary-builder").hidden = true;
} else {
  const courseSelect = $("#course-select");
  const notesList = $("#notes-list");
  const generateButton = $("#generate-summary");
  let availableNotes = [];
  let courses = [];
  let user = null;

  courseSelect.replaceChildren(new Option("Checking your account…", ""));
  setStatus("Checking your sign-in and department access…");

  try {
    const session = await requireProfile();
    if (!session) {
      courseSelect.replaceChildren(new Option("Sign in to view courses", ""));
      setStatus("Your session could not be verified. Sign in again.");
    } else {
      const { profile } = session;
      user = session.user;
      $("#user-label").textContent = profile.full_name || user.email;

      if (!profile.department_id) {
        courseSelect.replaceChildren(new Option("Department not assigned", ""));
        notesList.textContent = "Your account does not have a department assigned. Contact an administrator.";
        $("#note-count").textContent = "Unavailable";
        setStatus("Your account has no department assigned. Courses cannot be displayed until this is corrected.");
      } else {
        courseSelect.replaceChildren(new Option("Loading courses…", ""));
        let courseQuery = supabase.from("courses")
          .select("id,code,title,course_departments!inner(department_id)")
          .eq("is_active", true);
        courseQuery = courseQuery.eq("course_departments.department_id", profile.department_id);
        const { data: courseData, error: courseError } = await courseQuery.order("code");

        if (courseError) {
          courseSelect.replaceChildren(new Option("Could not load courses", ""));
          notesList.textContent = "The course list could not be retrieved. Check your connection and try again.";
          $("#note-count").textContent = "Unavailable";
          setStatus("Course query failed: " + courseError.message);
        } else {
          courses = courseData || [];
          courseSelect.replaceChildren(new Option(courses.length ? "Select a course" : "No courses available", ""));
          courses.forEach(course => courseSelect.add(new Option(`${course.code} — ${course.title}`, course.id)));
          if (!courses.length) {
            notesList.textContent = "No active courses are assigned to your department yet.";
            $("#note-count").textContent = "0 courses";
            setStatus("No active courses were returned for your account.");
          } else {
            notesList.textContent = "Choose a course to see its notes.";
            $("#note-count").textContent = "Select a course first";
            setStatus("");
          }
        }
      }
    }
  } catch (error) {
    courseSelect.replaceChildren(new Option("Course list unavailable", ""));
    notesList.textContent = "The page could not finish loading your courses.";
    $("#note-count").textContent = "Unavailable";
    setStatus("Could not initialize the summarizer: " + (error?.message || "Unknown error"));
    console.error("Note summarizer initialization failed:", error);
  }

  courseSelect.addEventListener("change", loadNotes);
  generateButton.addEventListener("click", generateSummary);

    async function loadNotes() {
      notesList.replaceChildren();
      $("#note-count").textContent = "Loading…";
      if (!courseSelect.value) {
        notesList.textContent = "Choose a course to see its notes.";
        $("#note-count").textContent = "Select a course first";
        return;
      }
      const { data, error } = await supabase.from("course_resources")
        .select("id,title,file_name,file_path,mime_type,file_size,created_at")
        .eq("course_id", courseSelect.value).eq("resource_type", "note").eq("is_active", true)
        .order("created_at", { ascending: false });
      if (error) {
        notesList.textContent = "Could not load course notes.";
        $("#note-count").textContent = "Unavailable";
        return;
      }
      const supported = (data || []).filter(note => /\.(pdf|docx|pptx)$/i.test(note.file_name || ""));
      const { data: history } = await supabase.from("note_summary_history")
        .select("id,resource_id,status,created_at").eq("user_id", user.id);
      const staleBefore = Date.now() - 10 * 60 * 1000;
      const staleIds = (history || []).filter(item =>
        item.status === "generating" && new Date(item.created_at).getTime() < staleBefore
      ).map(item => item.id);
      if (staleIds.length) {
        await supabase.from("note_summary_history").delete().in("id", staleIds).eq("user_id", user.id);
      }
      const summarizedIds = new Set((history || [])
        .filter(item => item.status === "ready" || !staleIds.includes(item.id))
        .map(item => item.resource_id));
      availableNotes = supported;
      $("#note-count").textContent = `${supported.length} available`;
      if (!supported.length) {
        notesList.textContent = "No supported course notes are available for this course yet.";
        return;
      }
      supported.forEach(note => {
        const label = document.createElement("label");
        label.className = "note-choice";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.value = note.id;
        checkbox.disabled = summarizedIds.has(note.id);
        checkbox.addEventListener("change", updateSelection);
        const details = document.createElement("span");
        const title = document.createElement("strong");
        const meta = document.createElement("small");
        title.textContent = note.title;
        meta.textContent = `${(note.file_name.split(".").pop() || "").toUpperCase()} · ${formatSize(note.file_size)}${summarizedIds.has(note.id) ? " · Already summarized · See Summary history" : ""}`;
        details.append(title, meta);
        label.append(checkbox, details);
        notesList.append(label);
      });
      updateSelection();
    }

    function updateSelection() {
      const checked = [...notesList.querySelectorAll('input[type="checkbox"]:checked')];
      if (checked.length > 1) {
        checked[checked.length - 1].checked = false;
        setStatus("Select one note file at a time.");
      } else {
        setStatus("");
      }
      generateButton.disabled = notesList.querySelectorAll('input[type="checkbox"]:checked').length !== 1;
    }

    async function generateSummary() {
      const selectedId = notesList.querySelector('input[type="checkbox"]:checked')?.value;
      const note = availableNotes.find(item => item.id === selectedId);
      const course = (courses || []).find(item => item.id === courseSelect.value);
      if (!note || !course) return setStatus("Choose one course note first.");
      if (!window.jspdf?.jsPDF) return setStatus("The PDF generator did not load. Refresh the page and try again.");

      generateButton.disabled = true;
      generateButton.textContent = "Generating…";
      setStatus("Preparing your note. This can take up to a minute.");

      let historyId = null;
      let pdfPath = null;
      try {
        const { data: reservation, error: reserveError } = await supabase.from("note_summary_history")
          .insert({
            user_id: user.id,
            resource_id: note.id,
            course_id: course.id,
            course_code: course.code,
            course_title: course.title,
            source_title: note.title,
            status: "generating"
          })
          .select("id").single();
        if (reserveError || !reservation) {
          if (reserveError?.code === "23505") throw new Error("This note already has a saved summary. Open Summary history to view it.");
          throw new Error(reserveError?.message || "Could not reserve this note for summarization.");
        }
        historyId = reservation.id;

        const { data: authData, error: authError } = await supabase.auth.getSession();
        const accessToken = authData?.session?.access_token;
        if (authError || !accessToken) throw new Error("Your sign-in session expired. Sign in again.");

        const response = await fetch("/api/note-summary", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ courseId: course.id, resourceIds: [note.id] })
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || "The summary could not be generated.");

        const pdf = createSummaryPdf(payload, course, note);
        pdfPath = `${user.id}/${historyId}.pdf`;
        const { error: uploadError } = await supabase.storage.from("summary-pdfs").upload(pdfPath, pdf, {
          contentType: "application/pdf", upsert: false
        });
        if (uploadError) throw new Error("The summary was generated, but its PDF could not be saved: " + uploadError.message);

        const savedData = {
          summary: payload.summary,
          provider: payload.provider || "AI",
          sources: payload.sources || [note.title],
          noteCharacters: payload.noteCharacters || 0
        };
        const { data: savedRecord, error: updateError } = await supabase.from("note_summary_history")
          .update({ status: "ready", pdf_path: pdfPath, summary_data: savedData })
          .eq("id", historyId).eq("user_id", user.id)
          .select("id,status").maybeSingle();
        if (updateError) throw new Error("The summary was generated, but could not be saved to your history: " + updateError.message);
        if (!savedRecord || savedRecord.id !== historyId || savedRecord.status !== "ready") {
          throw new Error("The summary was generated, but the history record was not confirmed as saved. Please refresh Summary history before trying again.");
        }

        setStatus("Summary saved. Opening it now…", true);
        location.href = "./summary-session.html?id=" + encodeURIComponent(historyId);
      } catch (error) {
        if (pdfPath) await supabase.storage.from("summary-pdfs").remove([pdfPath]).catch(() => {});
        if (historyId) {
          const { error: cleanupError } = await supabase.from("note_summary_history")
            .delete().eq("id", historyId).eq("user_id", user.id).eq("status", "generating");
          if (cleanupError) console.error("Could not clear incomplete summary history reservation:", cleanupError.message);
        }
        setStatus(error.message || "The summary could not be generated. Please try again.");
        generateButton.disabled = false;
        generateButton.textContent = "Generate summary";
      }
    }

    function createSummaryPdf(payload, course, note) {
      const doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
      const margin = 48;
      const width = doc.internal.pageSize.getWidth() - margin * 2;
      const pageHeight = doc.internal.pageSize.getHeight();
      let y = 58;
      doc.setProperties({ title: (payload.summary?.title || note.title) + " — UNI-VERSE", subject: "Course note study summary" });

      const write = (value, size = 10, bold = false, gap = 7) => {
        doc.setFont("helvetica", bold ? "bold" : "normal");
        doc.setFontSize(size);
        const lines = doc.splitTextToSize(String(value ?? ""), width);
        const lineHeight = size * 1.45;
        if (y + lines.length * lineHeight > pageHeight - margin) { doc.addPage(); y = margin; }
        doc.text(lines, margin, y);
        y += lines.length * lineHeight + gap;
      };
      const heading = value => { y += 5; write(value, 13, true, 8); };
      const bullet = value => write("• " + value, 10, false, 4);

      write("UNI-VERSE | STUDY SUMMARY", 9, true, 12);
      write(payload.summary?.title || note.title, 21, true, 8);
      write(`${course.code} — ${course.title}`, 10, true, 4);
      write(`Source note: ${note.title}`, 9, false, 14);
      heading("Overview"); write(payload.summary?.overview || "");
      heading("Key points"); (payload.summary?.keyPoints || []).forEach(bullet);
      heading("Topic breakdown");
      (payload.summary?.sections || []).forEach(section => {
        write(section.heading, 11, true, 4);
        write(section.summary, 10, false, 4);
        (section.details || []).forEach(bullet);
      });
      if (payload.summary?.keyTerms?.length) {
        heading("Key terms");
        payload.summary.keyTerms.forEach(item => write(item.term + ": " + item.definition, 10, false, 5));
      }
      if (payload.summary?.formulas?.length) {
        heading("Formulas and equations");
        payload.summary.formulas.forEach(item => {
          write(item.name + ": " + item.expression, 10, true, 3);
          write(item.explanation, 9, false, 5);
        });
      }
      heading("Revision checklist");
      (payload.summary?.revisionChecklist || []).forEach(item => bullet("□ " + item));
      write("Revision aid only. Refer to the original course notes for full context.", 8, false, 0);
      return doc.output("blob");
    }

    function setStatus(message, success = false) {
      const status = $("#status");
      status.textContent = message;
      status.classList.toggle("success", success);
    }

    function formatSize(bytes) {
      if (bytes === null || bytes === undefined || Number.isNaN(Number(bytes))) return "Size unknown";
      if (Number(bytes) === 0) return "0 KB";
      return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }
}
