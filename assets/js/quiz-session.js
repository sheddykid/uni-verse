import { supabase, requireProfile, signOut } from "./supabase.js";
const $ = selector => document.querySelector(selector);
$("#logout")?.addEventListener("click", signOut);

const session = await requireProfile();
if (session) {
  const { profile, user } = session;
  $("#user-label").textContent = profile.full_name || user.email;
  const stored = localStorage.getItem("universeActiveQuiz") || sessionStorage.getItem("universeActiveQuiz");
  if (!stored) {
    $("#session-status").textContent = "No active quiz was found. Generate a quiz first.";
  } else {
    let active;
    try { active = JSON.parse(stored); } catch { active = null; }
    if (!active?.result?.questions?.length || !["mcq", "theory"].includes(active.quizMode)) {
      $("#session-status").textContent = "This practice session is invalid. Generate a new quiz.";
    } else {
      const { result, quizMode, resourceIds } = active;
      const savedAnswers = active.answers || {};
      const savedAssessments = active.assessments || {};
      const persistQuiz = () => {
        const updated = { ...active, answers: savedAnswers, assessments: savedAssessments };
        localStorage.setItem("universeActiveQuiz", JSON.stringify(updated));
        sessionStorage.setItem("universeActiveQuiz", JSON.stringify(updated));
      };
      const questions = result.questions;
      const course = result.course;
      const quizSessionId = result.quizSessionId || null;
      let theoryInputs = [];
      $("#quiz-title").textContent = `${course.code} — ${course.title}`;
      $("#quiz-sources").textContent = `Generated from: ${(result.sources || []).join(", ")}`;
      $("#mcq-panel").hidden = quizMode !== "mcq";
      $("#theory-panel").hidden = quizMode !== "theory";
      $("#session-status").textContent = `Prepared ${questions.length} ${quizMode === "mcq" ? "multiple-choice" : "theory"} questions${quizMode === "mcq" && result.reusedCount ? ` (${result.reusedCount} reused from the course question bank)` : ""}.`;
      if (quizMode === "mcq") renderMcq();
      else {
        try {
          renderTheory();
        } catch (error) {
          console.error("Theory question rendering failed:", error);
          const panel = $("#theory-panel");
          const root = $("#theory-questions");
          panel.hidden = false;
          root.hidden = false;
          root.replaceChildren();
          const fallback = document.createElement("p");
          fallback.className = "message";
          fallback.textContent = "The questions could not be displayed. Reload this practice session or generate the quiz again. " + (error?.message || "");
          root.append(fallback);
          setStatus("The quiz was generated, but the question display encountered an error.");
        }
        $("#submit-theory").addEventListener("click", submitTheory);
      }

      async function apiRequest(payload) {
        const { data: { session: authSession } } = await supabase.auth.getSession();
        if (!authSession?.access_token) throw new Error("Your session has expired. Sign in again.");
        const response = await fetch("/api/quizzes", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${authSession.access_token}` },
          body: JSON.stringify(payload)
        });
        const raw = await response.text();
        let data;
        try { data = raw ? JSON.parse(raw) : {}; }
        catch { throw new Error(`The quiz server returned an invalid response (HTTP ${response.status}).`); }
        if (!response.ok) throw new Error(data.error || `Quiz request failed (HTTP ${response.status}).`);
        return data;
      }

      function renderMcq() {
        const root = $("#mcq-questions"); root.replaceChildren();
        questions.forEach((item, index) => {
          const card = document.createElement("article"); card.className = "mcq-card";
          const heading = document.createElement("p"); heading.className = "quiz-question-number"; heading.textContent = `QUESTION ${index + 1} OF ${questions.length}`;
          const question = document.createElement("h3"); question.textContent = item.question; card.append(heading, question);
          const choices = document.createElement("div"); choices.className = "mcq-options";
          item.options.forEach((option, optionIndex) => {
            const label = document.createElement("label"); label.className = "mcq-option";
            const radio = document.createElement("input"); radio.type = "radio"; radio.name = `question-${index}`; radio.value = String(optionIndex);
            const text = document.createElement("span"); text.textContent = option;
            label.append(radio, text); choices.append(label);
          });
          card.append(choices); root.append(card);
        });
      }

      $("#submit-mcq").addEventListener("click", async () => {
        const answers = questions.map((_, index) => {
          const selected = document.querySelector(`input[name="question-${index}"]:checked`);
          return selected ? Number(selected.value) : -1;
        });
        if (answers.some(value => value < 0)) { setStatus("Answer every question before submitting."); return; }
        if (!quizSessionId) { setStatus("This quiz session is invalid. Generate a new quiz."); return; }
        const button = $("#submit-mcq");
        button.disabled = true; button.textContent = "Marking…";
        try {
          const marked = await apiRequest({ mode: "mcq_submit", courseId: course.id, resourceIds, quizSessionId, answers });
          const results = $("#mcq-results"); results.replaceChildren();
          const summary = document.createElement("div"); summary.className = "score-summary";
          const scoreTitle = document.createElement("h2"); scoreTitle.textContent = `Your score: ${marked.score} / ${marked.total}`;
          const scoreText = document.createElement("p"); scoreText.className = "muted"; scoreText.textContent = `${marked.percentage}% · Review the explanations below.`;
          summary.append(scoreTitle, scoreText); results.append(summary);
          (marked.review || []).forEach((item, index) => {
            const correct = item.selectedIndex === item.correctIndex, review = document.createElement("article");
            review.className = `answer-review ${correct ? "answer-correct" : "answer-incorrect"}`;
            const title = document.createElement("h3"); title.textContent = `${index + 1}. ${item.question}`;
            const chosen = document.createElement("p"); chosen.textContent = `Your answer: ${item.options[item.selectedIndex]}`;
            const right = document.createElement("p"); right.textContent = `Correct answer: ${item.options[item.correctIndex]}`;
            const explanation = document.createElement("p"); explanation.className = "muted"; explanation.textContent = item.explanation;
            review.append(title, chosen, right, explanation); results.append(review);
          });
          results.hidden = false; button.textContent = "Submitted";
          sessionStorage.removeItem("universeActiveQuiz");
          results.scrollIntoView({ behavior: "smooth", block: "start" });
        } catch (error) {
          setStatus(error.message || "Could not mark this quiz.");
          button.disabled = false; button.textContent = "Submit answers";
        }
      });

      function renderTheory() {
        const panel = document.getElementById("theory-panel");
        const root = document.getElementById("theory-questions");
        const button = document.getElementById("submit-theory");
        if (!panel || !root || !button) throw new Error("The theory quiz elements are missing from the page.");

        panel.removeAttribute("hidden");
        root.removeAttribute("hidden");
        root.style.setProperty("display", "grid", "important");
        root.replaceChildren();
        theoryInputs = [];

        const items = Array.isArray(questions) ? questions : Array.from(questions || []);
        if (!items.length) throw new Error("The generated quiz contains no question items.");

        items.forEach((item, index) => {
          const questionText = typeof item === "string"
            ? item
            : String(item?.question ?? item?.prompt ?? item?.questionText ?? item?.title ?? "");
          const card = document.createElement("article");
          card.className = "theory-card";
          card.style.setProperty("display", "block", "important");

          const number = document.createElement("p");
          number.className = "quiz-question-number";
          number.textContent = `THEORY QUESTION ${index + 1} OF ${items.length}`;

          const question = document.createElement("h3");
          question.textContent = questionText || "Question text is unavailable. Generate this quiz again.";

          const label = document.createElement("label");
          label.textContent = "Your answer";

          const area = document.createElement("textarea");
          area.rows = 6;
          area.maxLength = 6000;
          area.placeholder = "Write your answer here…";
          area.value = savedAnswers && typeof savedAnswers[index] === "string" ? savedAnswers[index] : "";
          area.addEventListener("input", () => {
            savedAnswers[index] = area.value;
            persistQuiz();
          });

          const feedback = document.createElement("div");
          feedback.className = "theory-feedback";
          feedback.hidden = true;
          label.append(area);
          card.append(number, question, label, feedback);
          root.append(card);

          const normalizedItem = item && typeof item === "object" ? { ...item, question: questionText } : { question: questionText };
          theoryInputs.push({ item: normalizedItem, area, feedback });

          const assessment = savedAssessments && savedAssessments[index];
          if (assessment && typeof assessment === "object") {
            try { renderTheoryFeedback(feedback, assessment); }
            catch (error) { console.warn("Could not restore saved theory feedback:", error); }
          }
        });

        button.disabled = false;
        button.textContent = "Submit all answers for feedback";
        setStatus(`Prepared ${items.length} theory questions. Write your answers below.`);
      }

      async function submitTheory() {
        const unanswered = theoryInputs.findIndex(entry => entry.area.value.trim().length < 5);
        if (unanswered !== -1) {
          setStatus(`Please complete theory question ${unanswered + 1} before submitting.`);
          theoryInputs[unanswered].area.focus();
          return;
        }
        const button = $("#submit-theory");
        button.disabled = true;
        for (let index = 0; index < theoryInputs.length; index++) {
          const { item, area, feedback } = theoryInputs[index];
          button.textContent = `Assessing answer ${index + 1} of ${theoryInputs.length}…`;
          feedback.hidden = true;
          try {
            const graded = await apiRequest({
              mode: "grade", courseId: course.id, resourceIds,
              question: item.question, markingGuide: item.markingGuide, answer: area.value
            });
            savedAssessments[index] = graded.assessment;
            persistQuiz();
            renderTheoryFeedback(feedback, graded.assessment);
          } catch (error) {
            feedback.replaceChildren();
            const message = document.createElement("p");
            message.textContent = error.message || "Could not assess this answer. You can retry the submission.";
            feedback.append(message);
            feedback.hidden = false;
          }
        }
        button.disabled = false;
        button.textContent = "Assess answers again";
        setStatus("Assessment finished. Review the feedback beneath each question.");
        $("#theory-questions").scrollIntoView({ behavior: "smooth", block: "start" });
      }

      function renderTheoryFeedback(root, data) {
        root.replaceChildren(); root.hidden = false;
        const score = document.createElement("h4"); score.textContent = `AI practice score: ${data.score}/10`;
        const feedback = document.createElement("p"); feedback.textContent = data.feedback;
        root.append(score, feedback);
        if (data.strengths?.length) appendList(root, "What you covered well", data.strengths);
        if (data.improvements?.length) appendList(root, "What to improve", data.improvements);
        const answerTitle = document.createElement("h4"); answerTitle.textContent = "Suggested answer";
        const answer = document.createElement("p"); answer.textContent = data.modelAnswer;
        root.append(answerTitle, answer);
      }
      function appendList(root, titleText, items) {
        const title = document.createElement("h4"); title.textContent = titleText;
        const list = document.createElement("ul");
        items.forEach(value => { const li = document.createElement("li"); li.textContent = value; list.append(li); });
        root.append(title, list);
      }
      function setStatus(message) { $("#session-status").textContent = message; }
    }
  }
}