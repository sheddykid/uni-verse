import { supabase, requireProfile, signOut } from "./supabase.js";
const $ = selector => document.querySelector(selector);
$("#logout")?.addEventListener("click", signOut);
const session = await requireProfile();
if (session) {
  $("#user-label").textContent = session.profile.full_name || session.user.email;
  $("#refresh-quiz-history").addEventListener("click", loadQuizHistory);
  await loadQuizHistory();
}

function renderAttemptReview(details, reviewItems, mode) {
  (reviewItems || []).forEach((item, index) => {
    const review = document.createElement("div");
    review.className = "quiz-history-review";
    const question = document.createElement("strong");
    question.textContent = (index + 1) + ". " + (item.question || "Theory response");
    review.append(question);
    if (mode === "mcq" && Array.isArray(item.options)) {
      const chosen = document.createElement("p");
      chosen.textContent = "Your answer: " + (item.options[item.selectedIndex] || "—");
      const correct = document.createElement("p");
      correct.textContent = "Correct answer: " + (item.options[item.correctIndex] || "—");
      const explanation = document.createElement("p");
      explanation.className = "muted";
      explanation.textContent = item.explanation || "";
      review.append(chosen, correct, explanation);
    } else if (item.assessment) {
      const answer = document.createElement("p");
      answer.textContent = "Your answer: " + (item.answer || "");
      const feedback = document.createElement("p");
      feedback.textContent = item.assessment.feedback || "";
      const model = document.createElement("p");
      model.textContent = "Suggested answer: " + (item.assessment.modelAnswer || "");
      review.append(answer, feedback, model);
    }
    details.append(review);
  });
}

async function loadQuizHistory() {
  const root = $("#quiz-history"), status = $("#quiz-history-status");
  if (!root) return;
  root.replaceChildren();
  status.textContent = "Loading your previous attempts…";
  const { data, error } = await supabase.from("quiz_attempts")
    .select("id,course_code,course_title,source_title,mode,score,total,percentage,completed_at")
    .order("completed_at", { ascending: false }).limit(50);
  if (error) {
    status.textContent = "Could not load quiz history. Refresh and try again.";
    return;
  }
  status.textContent = data.length ? data.length + " recent attempt" + (data.length === 1 ? "" : "s") : "";
  if (!data.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "No completed quiz attempts yet. Your scores will appear here after you submit a quiz or theory answer.";
    root.append(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  data.forEach(attempt => {
    const card = document.createElement("article");
    card.className = "quiz-history-card";
    const head = document.createElement("div");
    head.className = "quiz-history-head";
    const courseName = document.createElement("strong");
    courseName.textContent = attempt.course_code + " — " + attempt.course_title;
    const score = document.createElement("span");
    score.className = "quiz-history-score";
    score.textContent = attempt.score + "/" + (attempt.mode === "mcq" ? attempt.total : 10) + " · " + attempt.percentage + "%";
    head.append(courseName, score);
    const meta = document.createElement("p");
    meta.className = "resource-meta";
    meta.textContent = (attempt.mode === "mcq" ? "Multiple-choice quiz" : "Theory assessment") + " · " + attempt.source_title + " · " + new Date(attempt.completed_at).toLocaleString();
    card.append(head, meta);
    const details = document.createElement("details");
    details.className = "quiz-history-details";
    const summary = document.createElement("summary");
    summary.textContent = "Review this attempt";
    details.append(summary);
    details.addEventListener("toggle", async () => {
      if (!details.open || details.dataset.loaded === "true" || details.dataset.loading === "true") return;
      details.dataset.loading = "true";
      const loading = document.createElement("p");
      loading.className = "muted";
      loading.textContent = "Loading this attempt's review…";
      details.append(loading);
      const { data: reviewData, error: reviewError } = await supabase.from("quiz_attempts")
        .select("review,mode").eq("id", attempt.id).single();
      loading.remove();
      details.dataset.loading = "false";
      if (reviewError) {
        const message = document.createElement("p");
        message.className = "message";
        message.textContent = "Could not load this review. Close and reopen it to try again.";
        details.append(message);
        return;
      }
      renderAttemptReview(details, reviewData?.review, reviewData?.mode || attempt.mode);
      details.dataset.loaded = "true";
    });
    card.append(details);
    fragment.append(card);
  });
  root.append(fragment);
}
