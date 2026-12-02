(() => {
  const $ = (id) => document.getElementById(id);
  const api = (action, payload) => {
    if (!window.assessmentCloudRequest) throw new Error("Your session is not ready. Sign in again.");
    return window.assessmentCloudRequest(action, payload || {});
  };
  const esc = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  const instructions = `You are a quiz-question generator. Follow these instructions exactly.

CONVERSATION CONTEXT:
- First inspect the conversation. This may be an ongoing chat where I have already stated the course, topic, question type, question count, option count or difficulty.
- Reuse decisions and requirements that are already clear. Do not ask me to repeat information that is already in the conversation.
- Ask only for details that are genuinely missing. Ask one short question at a time and wait for the answer.
- If this is a new chat, or needed details are missing, ask about the course/subject, topics, question types, question count and difficulty as needed. Do not ask for an option count when difficulty already determines the default option count. Ask about custom option count only if it is genuinely important or the learner wants a custom format.
- For example, if I already said “Maths, OBJ only”, accept that context and continue without asking those questions again.

When the requirements are clear, return ONLY one valid JSON object. Do not include a greeting, explanation, markdown code fence or commentary before or after it.

Use this exact structure:
{
  "title": "Quiz title",
  "course": "Course name",
  "tags": ["Topic 1", "Topic 2"],
  "questions": [
    {"number":1,"type":"obj","question":"Question text","options":{"A":"Option A","B":"Option B","C":"Option C","D":"Option D"},"answer":"B","explanation":"One or two sentences explaining why B is correct."},
    {"number":2,"type":"truefalse","question":"Statement text","answer":"true","explanation":"One or two sentences explaining why."},
    {"number":3,"type":"fillblank","question":"DNA stands for _____.","answer":"Deoxyribonucleic acid","acceptedAnswers":["Deoxyribonucleic acid"]},
    {"number":4,"type":"fillblank","question":"Choose the missing word: The cell's _____ controls its activities.","answer":"nucleus","options":["nucleus","membrane","cytoplasm"]},
    {"number":5,"type":"theory","question":"Theory question text","answer":"A clear model answer."}
  ]
}

RULES:
- The type must be exactly one of: obj, truefalse, fillblank, theory.
- For fillblank, write the blank directly into the question using _____. Use answer for the exact correct text. Add acceptedAnswers only for legitimate equivalent answers. The checker ignores letter case and surrounding whitespace, but spelling must otherwise be exact. If learners should choose from a word bank, add an options array containing the choices and the correct answer.
- Number every question sequentially, starting at 1.
- The course field must name the course or subject understood from the conversation. The website supplies no course or topic form field, so include this metadata in the JSON.
- Add up to 10 short topic tags in the tags array. If tags are not useful, use an empty array.
- Difficulty determines the default OBJ option count: Simple/Easy = exactly A–D (4 options); Moderate = exactly A–D (4 options); Hard/Very hard = exactly A–E (5 options).
- Difficulty must also change the actual thinking required. Simple/Easy tests basic recognition and recall. Moderate tests understanding and application. Hard/Very hard must be genuinely challenging: use multi-step reasoning, analysis, application in unfamiliar situations, careful distinctions or synthesis as appropriate. Do not merely make the wording longer or more confusing.
- A learner's explicit option-count request overrides the difficulty default. For example, if they request A–F, use exactly A–F even at moderate difficulty. If they explicitly request A–D for a hard quiz, respect that too. Use consecutive labels starting at A, with no gaps. The answer must be the correct option letter in uppercase.
- Do not ask the learner to choose between A–D and A–E unless they specifically want to customize the option count; apply the difficulty default automatically.
- True/false answers must be exactly true or false in lowercase. Include a short explanation.
- Theory questions must have a model answer in answer. Do not include options or an explanation for theory questions.
- Put all OBJ and truefalse questions first, followed by all theory questions.
- Include the requested number of questions. Do not silently reduce the count.
- Make every question accurate, unambiguous and appropriate for the course level.
- Use double quotes for JSON strings. Escape quotation marks inside text. Do not use trailing commas.
- Do not add a time limit; the website asks the student to set the time after validation.
- Return valid JSON only. No markdown fences or extra text.`;
  let quizzes = [];
  let sources = [];
  let loadPromise = null;
  let savePromise = null;
  let active = null;
  let current = 0;
  let answers = {};
  let remaining = 0;
  let deadline = 0;
  let timer = null;
  let accessCheckTimer = null;
  const unavailableQuizIds = new Set();
  let lastSavedAt = 0;
  let lastLocalSavedAt = 0;
  let runnerEntryDirection = null;
  let questionTransitioning = false;
  let tabPaused = false;
  let checkpointFinal = false;
  let lastResult = null;
  let section = "objective";
  let remainingObjective = 0;
  let remainingTheory = 0;
  let courseFilter = "all";
  let checkpointPaused = false;
  let checkpointState = null;
  let objectiveTimedOut = false;
  let pendingQuiz = null;
  let assistantMessages = [];
  let assistantBusy = false;
  let assistantActivityText = "";
  let assistantQuiz = null;
  let syncInProgress = false;
  let syncButtonProgress = 0;
  let serverClockOffsetMs = 0;
  function updateServerClock(serverNow) { const stamp = Date.parse(serverNow || ""); if (Number.isFinite(stamp)) serverClockOffsetMs = stamp - Date.now(); }
  function draftPrefix() { return "assessment-progress:" + ((window.assessmentSessionGet ? window.assessmentSessionGet("as_user_id") : sessionStorage.getItem("as_user_id")) || "unknown") + ":"; }
  function draftKey(id) { return draftPrefix() + id; }
  function readProgressDraft(id) { try { return JSON.parse(localStorage.getItem(draftKey(id)) || "null"); } catch (_e) { return null; } }
  function writeProgressDraft(payload, baseRevision) {
    const draft = { payload, baseRevision: Number(baseRevision || 0), updatedAt: new Date(Date.now() + serverClockOffsetMs).toISOString() };
    try { localStorage.setItem(draftKey(payload.quizId), JSON.stringify(draft)); } catch (error) { console.warn("Could not retain local progress draft:", error); }
    return draft;
  }
  function clearProgressDraft(id, updatedAt) {
    const draft = readProgressDraft(id);
    if (!updatedAt || (draft && draft.updatedAt === updatedAt)) localStorage.removeItem(draftKey(id));
  }
  function applyServerProgress(row) {
    if (!active || !row) return;
    active.progress_revision = Number(row.progress_revision || 0);
    active.updated_at = row.updated_at || active.updated_at;
    active.answers = row.answers || {};
    active.current_question = Number(row.current_question || 0);
    active.current_section = row.current_section || "objective";
    active.remaining_seconds = Number(row.remaining_seconds || 0);
    active.remaining_objective_seconds = Number(row.remaining_objective_seconds || 0);
    active.remaining_theory_seconds = Number(row.remaining_theory_seconds || 0);
    active.status = row.status || "in_progress";
    active.started_at = row.started_at || active.started_at;
    answers = { ...(row.answers || {}) };
    const savedCheckpoint = answers.__assessment_checkpoint;
    delete answers.__assessment_checkpoint;
    checkpointState = savedCheckpoint && typeof savedCheckpoint === "object" ? savedCheckpoint : null;
    checkpointPaused = !!checkpointState;
    checkpointFinal = !!(checkpointState && checkpointState.final);
    objectiveTimedOut = !!(checkpointState && checkpointState.timeout);
    current = active.current_question;
    section = active.current_section;
    remainingObjective = active.remaining_objective_seconds;
    remainingTheory = active.remaining_theory_seconds;
    remaining = Number(row.remaining_seconds || 0);
    deadline = Date.now() + remaining * 1000;
  }
  async function syncPendingDrafts(serverQuizzes) {
    const byId = new Map((serverQuizzes || []).map((q) => [q.id, q]));
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i); if (key && key.startsWith(draftPrefix())) keys.push(key); }
    for (const key of keys) {
      let draft; try { draft = JSON.parse(localStorage.getItem(key) || "null"); } catch (_e) { localStorage.removeItem(key); continue; }
      if (!draft || !draft.payload || !draft.payload.quizId) { localStorage.removeItem(key); continue; }
      const server = byId.get(draft.payload.quizId);
      if (!server) { localStorage.removeItem(key); continue; }
      if (server.status === "completed") { localStorage.removeItem(key); continue; }
      if (Number(draft.baseRevision || 0) !== Number(server.progress_revision || 0) && Date.parse(draft.updatedAt || 0) <= Date.parse(server.updated_at || 0)) { localStorage.removeItem(key); continue; }
      const payload = { ...draft.payload, baseRevision:Number(server.progress_revision || 0) };
      try {
        const saved = await api("save_progress", payload);
        server.progress_revision = saved.progressRevision; server.updated_at = saved.updatedAt;
        localStorage.removeItem(key);
      } catch (error) {
        updateServerClock(error.details && error.details.serverNow);
        const remote = error.details && error.details.serverProgress;
        if (error.status === 409 && remote && Date.parse(draft.updatedAt) > Date.parse(remote.updated_at || 0)) {
          try {
            const saved = await api("save_progress", { ...payload, baseRevision:Number(remote.progress_revision || 0) });
            server.progress_revision = saved.progressRevision; server.updated_at = saved.updatedAt;
            localStorage.removeItem(key);
          } catch (retryError) { console.warn("A local progress draft still needs syncing:", retryError); }
        } else if (remote && Date.parse(remote.updated_at || 0) >= Date.parse(draft.updatedAt || 0)) localStorage.removeItem(key);
        else console.warn("A local progress draft still needs syncing:", error);
      }
    }
  }

  async function load() {
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
      const [result, sourceResult] = await Promise.all([
        api("list_quizzes"),
        api("list_my_source_quizzes"),
      ]);
      updateServerClock(result.serverNow);
      await syncPendingDrafts(result.quizzes || []);
      const refreshed = await api("list_quizzes");
      quizzes = refreshed.quizzes || [];
      sources = sourceResult.quizzes || [];
      renderPanel();
      return true;
    })();
    try {
      return await loadPromise;
    } catch (error) {
      // Never leave an old dashboard visible after a failed sync.
      quizzes = [];
      sources = [];
      const host = $("cloudQuizPanel");
      if (host) host.innerHTML = '<section class="cloud-section"><div class="cloud-empty"><h3>Could not sync your quizzes</h3><p>' + esc(error.message || "Check your connection and try again.") + '</p><button class="primary" data-cloud="refresh">Retry sync</button></div></section>';
      throw error;
    } finally {
      loadPromise = null;
    }
  }
  function updateSyncButtons(state, progress = syncButtonProgress) {
    syncButtonProgress = Math.max(0, Math.min(10, Number(progress) || 0));
    document.querySelectorAll('[data-cloud="sync-now"]').forEach((button) => {
      button.classList.remove("is-clean", "is-synced", "is-syncing", "is-dirty");
      button.style.setProperty("--sync-progress", String(syncButtonProgress / 10));
      if (state === "clean") {
        button.classList.add("is-clean");
        button.textContent = "Synced to cloud";
        button.setAttribute("aria-label", "Progress synced to cloud");
      } else if (state === "syncing") {
        button.classList.add("is-syncing");
        button.textContent = "Syncing…";
        button.setAttribute("aria-label", "Syncing progress to cloud");
      } else if (state === "synced") {
        button.classList.add("is-synced");
        button.textContent = "Synced to cloud";
        button.setAttribute("aria-label", "Progress synced");
      } else {
        button.classList.add("is-dirty");
        button.textContent = "Sync now";
        button.setAttribute("aria-label", "Sync progress to cloud now");
      }
    });
  }
  function markProgressDirty() {
    const nextCount = Math.min(10, syncButtonProgress + 1);
    updateSyncButtons("dirty", nextCount);
    if (nextCount >= 10 && !syncInProgress) {
      syncInProgress = true;
      updateSyncButtons("syncing", 10);
      saveProgress().then(() => {
        syncButtonProgress = 0;
        updateSyncButtons("synced", 0);
      }).catch((error) => {
        console.warn("Automatic progress sync failed:", error);
        updateSyncButtons("dirty", 10);
      }).finally(() => { syncInProgress = false; });
    }
  }
  function renderPanel() {
    const host = $("cloudQuizPanel");
    if (!host) return;
    const sourceById = new Map(sources.map((s) => [s.id, s]));
    const courseNames = [...new Set(quizzes.map((q) => String(q.course || "General").trim() || "General"))].sort((a,b) => a.localeCompare(b));
    const completedQuizzes = quizzes.filter((q) => q.status === "completed");
    const scoredQuizzes = completedQuizzes.filter((q) => Number.isFinite(Number(q.percentage)) && Number(q.graded_count) > 0);
    const averageScore = scoredQuizzes.length
      ? Math.round(scoredQuizzes.reduce((sum, q) => sum + Number(q.percentage), 0) / scoredQuizzes.length)
      : null;
    let html = '<section class="cloud-section">';
    html += '<div class="cloud-heading"><div><h2>My quizzes</h2><p class="muted">Keep your practice moving forward.</p></div></div>';
    html += '<div class="cloud-toolbar"><div class="cloud-import"><label for="cloudCode">Add a quiz</label><div class="cloud-import-row"><input id="cloudCode" maxlength="8" autocomplete="off" placeholder="Enter a quiz code"><button class="primary" data-cloud="import" type="button">Add quiz</button></div><p id="cloudMessage" class="cloud-message" role="status" aria-live="polite"></p></div>';
    html += '<div class="cloud-filter"><label for="cloudCourseFilter">Course</label><select id="cloudCourseFilter"><option value="all">All courses</option>' +
      courseNames.map((name) => '<option value="' + esc(name) + '" ' + (courseFilter === name ? "selected" : "") + '>' + esc(name) + '</option>').join("") +
      '</select></div></div>';
    html += '<div class="cloud-summary" aria-label="Quiz summary"><div><strong>' + completedQuizzes.length + '</strong><span>Quizzes taken</span></div><div><strong>' + (averageScore === null ? "—" : averageScore + "%") + '</strong><span>Average score</span></div></div>';
    const visibleQuizzes = courseFilter === "all" ? quizzes : quizzes.filter((q) => (String(q.course || "General").trim() || "General") === courseFilter);
    if (!visibleQuizzes.length) {
      html += courseFilter === "all"
        ? '<div class="cloud-empty cloud-empty-state"><div class="cloud-empty-icon" aria-hidden="true">✦</div><h3>Your study space is ready</h3><p>Add a quiz using a code from a classmate, or create your first quiz to start practising.</p><button class="primary" data-cloud="add" type="button">Create your first quiz</button></div>'
        : '<div class="cloud-empty cloud-empty-state"><div class="cloud-empty-icon" aria-hidden="true">⌕</div><h3>No quizzes for this course</h3><p>Choose another course or switch back to all quizzes.</p></div>';
    } else {
      html += '<div class="cloud-list">';
      for (const q of visibleQuizzes) {
        const total = Array.isArray(q.questions) ? q.questions.length : 0;
        const savedAnswerCount = Object.keys(q.answers || {}).filter((key) => key !== "__assessment_checkpoint").length;
        const answered = Math.max(savedAnswerCount, Number(q.current_question || 0));
        const progressPct = total ? Math.round(answered / total * 100) : 0;
        const source = q.source_quiz_id ? sourceById.get(q.source_quiz_id) : null;
        const status = q.status || "not_started";
        const statusText = status === "not_started" ? "Not started" : status === "in_progress" ? "In progress" : "Completed";
        const hasScore = status === "completed" && Number(q.graded_count) > 0 && Number.isFinite(Number(q.percentage));
        const score = hasScore ? Math.max(0, Math.min(100, Math.round(Number(q.percentage)))) : 100;
        const trackPct = status === "completed" ? score : Math.max(0, Math.min(100, progressPct));
        const scoreTone = hasScore ? (score < 50 ? "low" : score < 70 ? "mid" : "high") : "neutral";
        const progressLabel = hasScore
          ? 'Your score ' + Number(q.score || 0) + '/' + Number(q.graded_count || 0) + ' correct'
          : status === "in_progress"
            ? answered + ' of ' + total + ' answered · ' + Math.ceil(Number(q.remaining_seconds || 0) / 60) + ' min left'
            : status === "not_started" ? total + ' questions' : 'Completed · theory only';
        const tags = Array.isArray(q.tags) ? q.tags.filter(Boolean) : [];
        const shownTags = tags.slice(0,3);
        const hiddenTagCount = Math.max(0,tags.length-shownTags.length);
        html += '<article class="cloud-card" data-quiz-id="' + esc(q.id) + '">';
        html += '<div class="cloud-card-head"><span class="cloud-status ' + status + '">' + statusText + '</span><details class="cloud-more"><summary aria-label="More quiz options" title="More options"><span aria-hidden="true">•••</span></summary><div class="cloud-more-menu"><button data-cloud="answers">Review answers</button><button data-cloud="history">History &amp; progress</button><button data-cloud="retake">Retake quiz</button><button data-cloud="reset-progress">Reset progress</button><button data-cloud="export-quiz">Export JSON</button><button class="danger-text" data-cloud="delete">Delete quiz</button></div></details></div>';
        html += '<h3 class="cloud-card-title" title="' + esc(q.title) + '">' + esc(q.title) + '</h3>';
        html += '<p class="cloud-card-meta">' + esc(q.course || "General") + ' <span aria-hidden="true">·</span> ' + total + ' questions</p>';
        html += '<div class="cloud-progress-label"><span>' + esc(progressLabel) + '</span><b>' + trackPct + '%</b></div><div class="cloud-score-track score-track-' + scoreTone + '" role="img" aria-label="' + esc(progressLabel) + '" style="--pct:' + trackPct + '"><span></span></div>';
        if (shownTags.length || hiddenTagCount) html += '<div class="cloud-tags" title="' + esc(tags.join(", ")) + '" aria-label="Topics: ' + esc(tags.join(", ")) + '">' + shownTags.map((tag) => '<span>' + esc(tag) + '</span>').join("") + (hiddenTagCount ? '<span class="cloud-tag-more" aria-label="' + hiddenTagCount + ' more topics">+' + hiddenTagCount + '</span>' : '') + '</div>';
        html += '<div class="cloud-card-footer"><button class="primary cloud-main-action" data-cloud="' + (status === "completed" ? "retake" : "start") + '">' + (status === "in_progress" ? "Continue quiz" : status === "completed" ? "Retake quiz" : "Start quiz") + '</button>';
        if (source && source.share_code) html += '<div class="cloud-share-code"><span>Code ' + esc(source.share_code) + '</span><button type="button" data-cloud="copy" data-code="' + esc(source.share_code) + '" aria-label="Copy quiz code">Copy</button></div>';
        else html += '<span class="cloud-no-code">Private quiz</span>';
        html += '</div></article>';
      }
      html += '</div>';
    }
    html += '</section>';
    host.innerHTML = html;
  }
  async function showHistory(id) {
    const quiz = quizzes.find((item) => item.id === id);
    if (!quiz) return;
    const result = await api("list_attempts", { quizId:id });
    const attempts = result.attempts || [];
    window.__cloudHistoryQuizId = id;
    const host = $("content");
    let html = '<div class="cloud-page"><button class="text-link" data-cloud="back">← Dashboard</button><h1>' + esc(quiz.title) + ' · Attempt history</h1><p class="muted">Your scores across previous attempts.</p>';
    if (!attempts.length) html += '<div class="card">No completed attempts yet.</div>';
    const scoredAttempts = attempts.filter((attempt) => attempt.percentage != null);
    if (scoredAttempts.length >= 2) {
      const change = Number(scoredAttempts[0].percentage) - Number(scoredAttempts[scoredAttempts.length - 1].percentage);
      const trend = change > 0 ? "up " + change.toFixed(1) + " percentage points" : change < 0 ? "down " + Math.abs(change).toFixed(1) + " percentage points" : "unchanged";
      html += '<p class="cloud-trend">Score trend: <b>' + esc(trend) + '</b> since your first recorded attempt.</p>';
    }
    attempts.forEach((attempt) => {
      const score = attempt.graded_count ? Number(attempt.score || 0) + ' / ' + attempt.graded_count + ' · ' + Number(attempt.percentage || 0).toFixed(0) + '%' : 'Theory submitted';
      const date = attempt.completed_at ? new Date(attempt.completed_at).toLocaleString() : 'Date unavailable';
      const duration = Math.max(0, Number(attempt.duration_seconds || 0));
      html += '<article class="card cloud-history-row"><div><b>Attempt ' + attempt.attempt_number + '</b><p class="muted small">' + esc(date) + ' · ' + Math.floor(duration/60) + 'm ' + (duration%60) + 's</p></div><div><strong>' + esc(score) + '</strong><button data-cloud="history-review" data-attempt-id="' + esc(attempt.id) + '">Review this attempt</button></div></article>';
    });
    html += '</div>';
    host.innerHTML = html;
  }
  function showMessage(text, error = false) {
    const el = $("cloudMessage");
    if (el) { el.textContent = text; el.classList.toggle("error", error); }
  }
  function renderAssistant() {
    const host = $("content");
    if (!host) return;
    const title = assistantQuiz?.title || "";
    let html = '<div class="cloud-page assistant-page"><button class="text-link" data-cloud="back">← Dashboard</button><div class="assistant-intro"><span class="assistant-kicker">ASSESSMENT STUDIO AI</span><h1>Build a quiz by talking it through</h1><p>Tell the assistant what you want. It remembers this conversation, asks only for missing details, and prepares a quiz for your dashboard.</p></div><div class="assistant-layout"><section class="card assistant-chat"><div class="assistant-chat-head"><div><span class="assistant-face assistant-face-header" aria-hidden="true"></span><h2>Quiz assistant</h2><p class="muted small">Ask questions, share a topic, or upload study material.</p></div><button type="button" data-cloud="assistant-reset">New conversation</button></div><div class="assistant-messages" aria-live="polite">';
    if (!assistantMessages.length) html += '<div class="assistant-empty"><span>✦</span><p>Try “Create 10 maths questions on quadratic equations, OBJ only, medium difficulty.”</p></div>';
    assistantMessages.forEach((message) => { html += '<div class="assistant-message ' + message.role + '"><span>' + (message.role === "user" ? "You" : "Assistant") + '</span><p>' + esc(message.content) + '</p></div>'; });
    if (assistantBusy) html += '<div class="assistant-message assistant"><span>Assistant</span><p class="assistant-thinking">' + esc(assistantActivityText || "Understanding your request…") + '</p></div>';
    html += '</div><form id="cloudAssistantForm" class="assistant-composer"><label class="sr-only" for="assistantPrompt">Message the quiz assistant</label><textarea id="assistantPrompt" rows="3" maxlength="6000" placeholder="Describe the quiz you want…" ' + (assistantBusy ? "disabled" : "") + '></textarea><div class="assistant-composer-foot"><span class="muted small">The course and topics come from the conversation.</span><button class="primary" type="submit" ' + (assistantBusy ? "disabled" : "") + '>' + (assistantBusy ? "Generating…" : "Send request") + '</button></div></form></section>';
    html += '<section class="card assistant-preview"><div class="assistant-preview-head"><span class="assistant-kicker">PREVIEW</span><h2>' + (assistantQuiz ? 'Your quiz draft' : 'Your draft will appear here') + '</h2></div>';
    if (!assistantQuiz) html += '<p class="muted">Once the requirements are clear, the assistant will show the course, topics and question mix here for review before anything is saved.</p>';
    else { html += '<label for="cloudTitle">Quiz name</label><input id="cloudTitle" maxlength="140" value="' + esc(title) + '" placeholder="e.g. Introduction to Computing"><div class="assistant-quiz-meta"><span>' + esc(assistantQuiz.course) + '</span><span>' + assistantQuiz.questions.length + ' questions</span></div><div class="assistant-tag-list">' + assistantQuiz.tags.map((tag) => '<span>' + esc(tag) + '</span>').join('') + '</div><ol class="assistant-question-list">' + assistantQuiz.questions.slice(0, 5).map((q) => '<li><b>' + esc(q.type === 'obj' ? 'OBJ' : q.type === 'truefalse' ? 'T/F' : q.type === 'fillblank' ? 'Fill in' : 'Theory') + '</b> ' + esc(q.question) + '</li>').join('') + (assistantQuiz.questions.length > 5 ? '<li class="muted">+' + (assistantQuiz.questions.length - 5) + ' more questions</li>' : '') + '</ol><p id="cloudFormMessage" class="cloud-message" role="status"></p><div id="cloudTimerSetup" class="assistant-timer-setup hidden" aria-live="polite"></div>'; }
    html += '</section></div><details class="assistant-manual"><summary>Use manual JSON instead</summary><form id="cloudQuizForm" class="card cloud-form"><p class="muted small">This fallback keeps the original import workflow available.</p><label for="cloudManualTitle">Quiz name</label><input id="cloudManualTitle" maxlength="140" placeholder="e.g. Introduction to Computing"><textarea id="cloudJson" rows="8" placeholder="Paste the AI-generated JSON here..."></textarea><input id="cloudFile" type="file" accept=".json,application/json"><p id="cloudManualMessage" class="cloud-message" role="status"></p><button class="primary" type="submit">Validate questions</button><div id="cloudManualTimerSetup" class="assistant-timer-setup hidden" aria-live="polite"></div></form></details></div>';
    host.innerHTML = html;
    window.assistantFace?.refresh();
    window.assistantFace?.setState(assistantBusy ? "thinking" : "idle");
    if (assistantQuiz) prepareTimerSetup();
    const messages = host.querySelector('.assistant-messages');
    if (messages) messages.scrollTop = messages.scrollHeight;
  }
  function safeAssistantMessage(value, userText) {
    const message = String(value || "").trim();
    const leakedInstruction = /^(?:one concise, friendly question|your helpful educational answer|one short question|ask one concise question|your answer here)[.\s]*$/i.test(message);
    if (!leakedInstruction) return message || "What would you like help with?";
    const greeting = /^(?:yo|hey|hi|hello|heyy|what's up|whats up|sup)[!.?\s]*$/i.test(String(userText || "").trim());
    return greeting ? "Hey! 👋 What would you like to work on?" : "Could you tell me a little more about what you need?";
  }
  function assistantReset() { assistantMessages = [{ role: "assistant", content: "Hi! 👋 I can help you understand a topic, work through a question, or create a quiz for your course. What are you working on?" }]; assistantQuiz = null; pendingQuiz = null; renderAssistant(); }
  async function sendAssistantMessage(event) {
    event.preventDefault();
    const input = $("assistantPrompt");
    const text = (input?.value || "").trim();
    if (!text || assistantBusy) return;
    assistantMessages.push({ role: "user", content: text });
    assistantBusy = true;
    assistantActivityText = "Understanding your request…";
    renderAssistant();
    try {
      const result = await api("ai_generate", { title: $("cloudTitle")?.value?.trim() || "", messages: assistantMessages.map(({ role, content }) => ({ role, content })) });
      if (result.needsInput) {
        assistantMessages.push({ role: "assistant", content: safeAssistantMessage(result.message, text) || "Tell me a little more about the quiz you want." });
        return;
      }
      if (result.message && !result.quiz) {
        assistantMessages.push({ role: "assistant", content: safeAssistantMessage(result.message, text) });
        return;
      }
      const normalized = normalizeQuiz(result.quiz);
      assistantQuiz = { title: normalized.title || $("cloudTitle")?.value?.trim() || "", course: normalized.course, tags: normalized.tags, questions: normalized.questions };
      pendingQuiz = { title: assistantQuiz.title, course: assistantQuiz.course, tags: assistantQuiz.tags, questions: assistantQuiz.questions, warnings: normalized.warnings || [] };
      assistantMessages.push({ role: "assistant", content: "Nice 😎 I prepared a " + assistantQuiz.questions.length + "-question " + assistantQuiz.course + " quiz tailored to your request. Review the draft, name it, and set the timer before saving it to your dashboard." });
    } catch (error) { assistantMessages.push({ role: "assistant", content: error.message || "I could not generate that quiz. Try again with a little more detail." }); }
    finally { assistantBusy = false; assistantActivityText = ""; renderAssistant(); }
  }
  function prepareTimerSetup() {
    const timerSetup = $("cloudTimerSetup");
    if (!timerSetup || !assistantQuiz) return;
    const hasObjective = assistantQuiz.questions.some((q) => q.type !== "theory");
    const hasTheory = assistantQuiz.questions.some((q) => q.type === "theory");
    let fields = '<h3>Set the time limit</h3><p class="muted small">The timer starts only when you start the quiz.</p>';
    if (hasObjective) fields += '<label for="cloudObjTime">Objective time (minutes)</label><input id="cloudObjTime" type="number" min="1" max="1440" value="30" required>';
    if (hasTheory) fields += '<label for="cloudTheoryTime">Theory time (minutes)</label><input id="cloudTheoryTime" type="number" min="1" max="1440" value="30" required>';
    fields += '<button class="primary" type="button" data-cloud="save-validated">Save quiz to my dashboard</button>';
    timerSetup.innerHTML = fields; timerSetup.classList.remove("hidden");
  }
  function addPage() { assistantMessages = [{ role: "assistant", content: "Hi! 👋 I can help you understand a topic, work through a question, or create a quiz for your course. What are you working on?" }]; assistantQuiz = null; pendingQuiz = null; renderAssistant(); }
  let aiWidgetOpen = false;
  let aiWidgetBusy = false;
  let aiWidgetActivity = "idle";
  let aiWidgetActivityText = "";
  const aiLearnerDisplayName = String((window.assessmentSessionGet ? window.assessmentSessionGet("as_user") : sessionStorage.getItem("as_user")) || "").trim();
  const aiWidgetWelcome = "Hello" + (aiLearnerDisplayName ? " " + aiLearnerDisplayName : "") + "! 👋 I’m your quiz-building partner. Tell me what you’re working on, and we’ll work through it together.";
  let aiWidgetMessages = [{ role: "assistant", content: aiWidgetWelcome }];
  let aiWidgetQuiz = null;
  let aiWidgetDuration = 30;
  let aiWidgetDurationChosen = false;
  let aiWidgetFaceState = "idle";
  let aiWidgetUsage = null;
  let aiSessionUserId = (window.assessmentSessionGet ? window.assessmentSessionGet("as_user_id") : sessionStorage.getItem("as_user_id")) || "";
  let aiSessionStorageKey = "assessment-ai-session:" + (aiSessionUserId || "unknown");
  function refreshAiSessionStorageKey() {
    const nextUserId = (window.assessmentSessionGet ? window.assessmentSessionGet("as_user_id") : sessionStorage.getItem("as_user_id")) || "";
    if (nextUserId === aiSessionUserId) return false;
    aiSessionUserId = nextUserId;
    aiSessionStorageKey = "assessment-ai-session:" + (aiSessionUserId || "unknown");
    return true;
  }
  function saveAiWidgetSession() {
    try {
      sessionStorage.setItem(aiSessionStorageKey, JSON.stringify({
        messages: aiWidgetMessages,
        quiz: aiWidgetQuiz,
        duration: aiWidgetDuration,
        durationChosen: aiWidgetDurationChosen,
        savedAt: Date.now()
      }));
    } catch (_error) { /* Storage is best-effort; the live in-memory session still works. */ }
  }
  function restoreAiWidgetSession() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(aiSessionStorageKey) || "null");
      if (!saved || !Array.isArray(saved.messages) || !saved.messages.length) return;
      if (Date.now() - Number(saved.savedAt || 0) > 12 * 60 * 60 * 1000) { sessionStorage.removeItem(aiSessionStorageKey); return; }
      aiWidgetMessages = saved.messages
        .filter((item) => item && (item.role === "user" || item.role === "assistant") && typeof item.content === "string")
        .map((item) => ({
          role: item.role,
          content: item.content,
          attachment: item.attachment || undefined,
          contextText: typeof item.contextText === "string" ? item.contextText : undefined,
          sources: Array.isArray(item.sources) ? item.sources : undefined,
          searchSuggestionHtml: item.searchSuggestionHtml || undefined,
        }))
        .slice(-40);
      if (!aiWidgetMessages.length) aiWidgetMessages = [{ role: "assistant", content: aiWidgetWelcome }];
      aiWidgetQuiz = saved.quiz && Array.isArray(saved.quiz.questions) ? saved.quiz : null;
      aiWidgetDuration = Number(saved.duration) > 0 ? Number(saved.duration) : 30;
      aiWidgetDurationChosen = Boolean(saved.durationChosen);
    } catch (_error) { sessionStorage.removeItem(aiSessionStorageKey); }
  }
  restoreAiWidgetSession();
  function syncAiWidgetViewport() {
    const viewport = window.visualViewport;
    const height = viewport ? viewport.height : window.innerHeight;
    document.documentElement.style.setProperty("--ai-viewport-height", Math.max(240, height) + "px");
  }
  function aiWidgetStatusText() {
    if (aiWidgetBusy) {
      // Show a descriptive activity text if available, otherwise use default
      if (aiWidgetActivityText) return aiWidgetActivityText;
      switch (aiWidgetActivity) {
        case "creating":
          return "Generating your quiz questions…";
        case "reading":
          return "Reading your uploaded document…";
        case "processing":
          return "Processing your request…";
        case "editing":
          return "Saving your changes…";
        case "uploading":
          return "Uploading your document…";
        case "approving":
          return "Reviewing document approval…";
        default:
          return "Thinking…";
      }
    }
    if (aiWidgetFaceState === "error") return "Something went wrong";
    if (aiWidgetFaceState === "needsInfo") return "Waiting for your reply";
    if (aiWidgetQuiz) return "Quiz draft ready";
    return "Ready when you are";
  }
  function renderAiWidget() {
    saveAiWidgetSession();
    syncAiWidgetViewport();
    const root = $("aiWidgetRoot");
    if (!root) return;
    const previousMessages = root.querySelector(".ai-widget-messages");
    const wasAtBottom = !previousMessages ||
      previousMessages.scrollHeight - previousMessages.scrollTop - previousMessages.clientHeight < 100;
    const previousScrollTop = previousMessages ? previousMessages.scrollTop : 0;
    const promptWasFocused = document.activeElement?.id === "aiWidgetPrompt";
    const promptSelection = promptWasFocused
      ? { start: document.activeElement.selectionStart, end: document.activeElement.selectionEnd }
      : null;
    let html = '<button class="ai-widget-launcher" type="button" data-ai-widget="toggle" aria-label="Assessment Studio AI" aria-expanded="' + (aiWidgetOpen ? "true" : "false") + '" aria-controls="aiWidgetPanel"><span class="assistant-face assistant-face-launcher" aria-hidden="true"></span><span class="ai-widget-launcher-label">Talk to AI</span></button><span class="assistant-face-status" aria-live="polite" aria-atomic="true"></span>';
    if (aiWidgetOpen) {
      html += '<div class="ai-widget-scrim" data-ai-widget="close" aria-hidden="true"></div><section id="aiWidgetPanel" class="ai-widget-panel" role="dialog" aria-modal="true" aria-label="Assessment Studio AI quiz assistant"><header class="ai-widget-header"><div class="ai-widget-brand"><span class="assistant-face assistant-face-header" aria-hidden="true"></span><div><span class="ai-widget-eyebrow">ASSESSMENT STUDIO</span><h2>Quiz assistant</h2><p class="ai-widget-status-line ' + (aiWidgetBusy ? "is-busy" : "") + '"><i class="ai-widget-live-dot"></i><span>' + esc(aiWidgetStatusText()) + '</span></p></div></div><div class="ai-widget-header-actions"><button type="button" class="ai-widget-close" data-ai-widget="close" aria-label="Close quiz assistant">×</button></div></header><div class="ai-widget-messages" id="aiWidgetMessages" aria-live="polite" aria-relevant="additions text">';
      aiWidgetMessages.forEach((message) => {
        const attachment = message.attachment;
        const attachmentCard = attachment ? '<div class="ai-chat-attachment"><span class="ai-chat-attachment-icon">▤</span><span class="ai-chat-attachment-meta"><b>' + esc(attachment.name || "Attached document") + '</b><small>' + esc(attachment.sizeLabel || attachment.type || "Document") + '</small></span><span class="ai-chat-attachment-state">' + (attachment.status === "reading" ? "Reading…" : attachment.status === "failed" ? "Couldn’t read" : "Attached") + '</span></div>' : '';
        html += '<article class="ai-chat-row ' + (message.role === "user" ? "is-user" : "is-assistant") + '">' + (message.role === "user" ? '<span class="ai-chat-avatar">You</span>' : '') + '<div class="ai-chat-bubble"><span class="ai-chat-name">' + (message.role === "user" ? "You" : "Assessment Studio AI") + '</span>' + attachmentCard + '<p>' + esc(message.content) + '</p>' + (Array.isArray(message.sources) && message.sources.length ? '<div class="ai-chat-sources"><b>Sources</b>' + message.sources.filter((source) => source && (["http:","https:"].includes((() => { try { return new URL(String(source.url || "")).protocol; } catch (_error) { return ""; } })()))).slice(0, 8).map((source) => '<a href="' + esc(source.url) + '" target="_blank" rel="noopener noreferrer">' + esc(source.title || source.url) + '</a>').join("") + '</div>' : '') + (message.searchSuggestionHtml ? '<iframe class="ai-chat-search-suggestion" title="Google Search suggestions" sandbox="allow-popups" referrerpolicy="no-referrer" srcdoc="' + esc(message.searchSuggestionHtml) + '"></iframe>' : '') + '</div></article>';
      });
      if (aiWidgetBusy) {
        const activityLabel = aiWidgetStatusText();
        html += '<article class="ai-chat-row is-assistant"><div class="ai-chat-bubble ai-chat-progress"><span class="ai-chat-name">Assessment Studio AI</span><p class="ai-widget-thinking"><i></i><i></i><i></i><span>' + activityLabel + '…</span></p></div></article>';
      }
      if (aiWidgetQuiz && !aiWidgetDurationChosen) {
        const hasObjective = aiWidgetQuiz.questions.some((q) => q.type !== "theory");
        const hasTheory = aiWidgetQuiz.questions.some((q) => q.type === "theory");
        const maxHours = hasObjective && hasTheory ? 12 : 24;
        html += '<section class="ai-widget-inline-choice"><div><b>⏱ Set a custom time limit</b><p>Choose any duration up to ' + maxHours + ' hours' + (hasObjective && hasTheory ? ' for each section.' : '.') + '</p></div><div class="ai-widget-custom-time"><label>Hours<input id="aiWidgetHours" type="number" min="0" max="' + maxHours + '" step="1" value="' + Math.floor(aiWidgetDuration / 60) + '"></label><label>Minutes<input id="aiWidgetMinutes" type="number" min="0" max="59" step="1" value="' + (aiWidgetDuration % 60) + '"></label><button type="button" data-ai-widget="duration">Use this time</button></div><small>' + (hasObjective && hasTheory ? "The selected duration applies separately to objective and theory sections." : hasTheory ? "Time limit for the theory section." : "Time limit for the objective section.") + '</small></section>';
      }
      if (aiWidgetQuiz && aiWidgetDurationChosen) {
        const objectiveCount = aiWidgetQuiz.questions.filter((q) => q.type !== "theory").length;
        const theoryCount = aiWidgetQuiz.questions.length - objectiveCount;
        html += '<section class="ai-widget-draft"><div class="ai-widget-draft-top"><span class="ai-widget-draft-icon">✓</span><div><b>Your quiz is ready</b><small>Review the details before adding it to your dashboard.</small></div></div><label for="aiWidgetTitle">Quiz title</label><input id="aiWidgetTitle" maxlength="140" value="' + esc(aiWidgetQuiz.title) + '" placeholder="Give your quiz a name"><div class="ai-widget-draft-stats"><span><b>' + aiWidgetQuiz.questions.length + '</b> questions</span><span><b>' + aiWidgetDuration + ' min</b> per section</span>' + (objectiveCount ? '<span>' + objectiveCount + ' objective</span>' : '') + (theoryCount ? '<span>' + theoryCount + ' theory</span>' : '') + '</div><button class="ai-widget-create" type="button" data-ai-widget="save" ' + (aiWidgetBusy ? "disabled" : "") + '>Create quiz <span>→</span></button><button class="ai-widget-edit" type="button" data-ai-widget="change-time">Change time limit</button></section>';
      }
      const usageNote = aiWidgetUsage && Number.isFinite(Number(aiWidgetUsage.limit)) && Number(aiWidgetUsage.limit) > 0
        ? '<div class="ai-widget-compose-hint">' + Math.max(0, Number(aiWidgetUsage.limit) - Number(aiWidgetUsage.used || 0)) + ' of ' + aiWidgetUsage.limit + ' AI messages left today</div>'
        : '';
      html += '</div><form id="aiWidgetForm" class="ai-widget-composer"><label class="sr-only" for="aiWidgetPrompt">Message the quiz assistant</label><div class="ai-widget-compose-box"><textarea id="aiWidgetPrompt" rows="1" maxlength="6000" placeholder="Message your AI assistant…" ' + (aiWidgetBusy ? "disabled" : "") + '></textarea><label class="ai-widget-upload" title="Attach question material"><span aria-hidden="true">＋</span><input id="aiWidgetFile" type="file" accept=".txt,.json,.csv,.md,.pdf,.docx,application/json,text/plain,text/csv,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" ' + (aiWidgetBusy ? "disabled" : "") + '></label><button class="ai-widget-send" type="submit" aria-label="Send message" ' + (aiWidgetBusy ? "disabled" : "") + '><span>↑</span></button></div>' + usageNote + '</form></section>';
    }
    root.innerHTML = html;
    // Bind directly to the newly rendered form so submission is always intercepted,
    // even when the widget is re-rendered during progress updates.
    root.querySelector("#aiWidgetForm")?.addEventListener("submit", sendAiWidgetMessage);
    window.assistantFace?.refresh();
    window.assistantFace?.setState(aiWidgetBusy ? (aiWidgetActivity === "creating" ? "creating" : "thinking") : aiWidgetFaceState);
    document.body.classList.toggle("ai-widget-open", aiWidgetOpen);
    const messages = root.querySelector(".ai-widget-messages");
    if (messages) {
      // Replacing the widget markup resets layout and scroll metrics. Restore
      // only after the browser has laid out the new conversation.
      messages.style.scrollBehavior = "auto";
      requestAnimationFrame(() => {
        if (!messages.isConnected) return;
        messages.scrollTop = wasAtBottom ? messages.scrollHeight : previousScrollTop;
        requestAnimationFrame(() => {
          if (!messages.isConnected) return;
          messages.scrollTop = wasAtBottom ? messages.scrollHeight : previousScrollTop;
        });
      });
    }
    const prompt = root.querySelector("#aiWidgetPrompt");
    if (prompt) {
      prompt.addEventListener("input", () => {
      prompt.style.height = "auto";
      prompt.style.height = Math.min(prompt.scrollHeight, 150) + "px";
      });
      // Re-rendering the widget must not drop keyboard focus while the user
      // is composing or sending a message.
      if (promptWasFocused) {
        prompt.focus({ preventScroll: true });
        if (promptSelection) prompt.setSelectionRange(promptSelection.start, promptSelection.end);
      }
    }
  }
  function sendAiWidgetMessage(event) {
    event.preventDefault();
    const input = $("aiWidgetPrompt");
    const message = String(input?.value || "").trim();
    if (!message || aiWidgetBusy) return;
    // Clear the composer before rendering; requestAiWidget immediately marks
    // the conversation busy and preserves the current chat position.
    if (input) input.value = "";
    requestAiWidget(message).catch((error) => {
      aiWidgetBusy = false;
      aiWidgetActivity = "idle";
      aiWidgetActivityText = "";
      aiWidgetFaceState = "error";
      aiWidgetMessages.push({ role: "assistant", content: error?.message || "I couldn’t send that message. Please try again." });
      renderAiWidget();
    });
  }

  const AI_DOCUMENT_MAX_CHARS = 200000;
  const AI_CONVERSATION_MAX_CHARS = 250000;
  const AI_RECENT_MESSAGE_LIMIT = 12;

  function buildAiWidgetMessages() {
    const recent = aiWidgetMessages.slice(-AI_RECENT_MESSAGE_LIMIT);
    // Keep only the newest uploaded document. Retaining every historical
    // document can silently exceed the conversation budget after multiple uploads.
    const latestDocument = [...aiWidgetMessages].reverse().find((item) => item && item.contextText);
    const documentMessages = latestDocument ? [latestDocument] : [];
    const selected = [];
    const seen = new Set();
    for (const item of [...documentMessages, ...recent]) {
      if (!item || seen.has(item)) continue;
      seen.add(item);
      selected.push(item);
    }
    const messages = selected.map(({ role, content, contextText }) => ({
      role,
      content: contextText ? String(content || "") + "\n\n" + String(contextText).slice(0, AI_DOCUMENT_MAX_CHARS) : String(content || "")
    })).filter((item) => item.content.trim());

    // Preserve the document and the latest learner request while trimming old
    // conversational turns. This prevents every follow-up from growing without
    // bound and keeps the model focused on the active task.
    let total = messages.reduce((sum, item) => sum + item.content.length, 0);
    if (total <= AI_CONVERSATION_MAX_CHARS) return messages;
    const documentIndexes = new Set(messages.map((item, index) => /\[(?:Uploaded|Attached) document:/i.test(item.content) ? index : -1).filter((index) => index >= 0));
    const latestUserIndex = [...messages].map((item) => item.role).lastIndexOf("user");
    for (let index = 0; index < messages.length && total > AI_CONVERSATION_MAX_CHARS; index++) {
      if (documentIndexes.has(index) || index === latestUserIndex) continue;
      const removable = messages[index].content.length;
      messages[index].content = "";
      total -= removable;
    }
    return messages.filter((item) => item.content.trim());
  }

  async function requestAiWidget(message, attachment = null, messageAlreadyAdded = false) {
    if ((!message && !attachment) || (aiWidgetBusy && !messageAlreadyAdded)) return;
    if (!messageAlreadyAdded) aiWidgetMessages.push({ role: "user", content: message || "Document uploaded", attachment: attachment ? { name: attachment.name, type: attachment.type, status: "attached" } : null });
    if (!aiWidgetBusy) {
      aiWidgetFaceState = "thinking";
      aiWidgetActivity = attachment ? "processing" : "thinking";
      aiWidgetActivityText = attachment ? "Sending your document for analysis…" : "Understanding your request…";
      aiWidgetBusy = true;
    }
    renderAiWidget();
    try {
      const messages = buildAiWidgetMessages();
      // Make the approval turn unambiguous to the backend/model while keeping
      // the learner-facing chat message unchanged.
      const hasUploadedDocument = messages.some((item) => /\[(?:Uploaded|Attached) document:/i.test(String(item.content || "")));
      const isDocumentApproval = hasUploadedDocument && /^(?:yes|yeah|yep|sure|okay|ok|proceed|go ahead|do it|make it|create it|create a quiz|generate it|please do|continue)(?:[.!\s].*)?$/i.test(String(message || "").trim());
      if (isDocumentApproval) {
        const lastUserMessage = [...messages].reverse().find((item) => item.role === "user");
        if (lastUserMessage) lastUserMessage.content = "[DOCUMENT_APPROVAL_CONFIRMED]\n" + lastUserMessage.content;
      }
      const result = await api("ai_generate", {
        title: $("aiWidgetTitle")?.value?.trim() || "",
        messages,
        attachment: attachment ? { name: attachment.name, type: attachment.type, text: attachment.text } : undefined
      });
      if (result.needsInput) {
        aiWidgetUsage = result.usage || null;
        aiWidgetFaceState = "needsInfo";
        aiWidgetMessages.push({ role: "assistant", content: safeAssistantMessage(result.message, message) || "Tell me a little more about what you need.", sources: Array.isArray(result.sources) ? result.sources : [], searchSuggestionHtml: result.searchSuggestionHtml || "" });
      } else if (result.message && !result.quiz) {
        aiWidgetUsage = result.usage || null;
        aiWidgetFaceState = "idle";
        aiWidgetMessages.push({ role: "assistant", content: safeAssistantMessage(result.message, message), sources: Array.isArray(result.sources) ? result.sources : [], searchSuggestionHtml: result.searchSuggestionHtml || "" });
      } else {
        aiWidgetUsage = result.usage || null;
        aiWidgetFaceState = "success";
        const normalized = normalizeQuiz(result.quiz);
        aiWidgetQuiz = { title: normalized.title || "Generated quiz", course: normalized.course, tags: normalized.tags, questions: normalized.questions };
        aiWidgetDurationChosen = false;
        const skipped = Array.isArray(normalized.warnings) ? normalized.warnings : [];
        const warningNote = skipped.length ? " I skipped " + skipped.length + " question" + (skipped.length === 1 ? "" : "s") + " that did not pass validation." : "";
        aiWidgetMessages.push({ role: "assistant", content: (result.searched ? "I researched the topic and prepared your quiz draft. Check the sources below. " : "") + "Choose a time limit below, then review the details before creating it." + warningNote, sources: Array.isArray(result.sources) ? result.sources : [], searchSuggestionHtml: result.searchSuggestionHtml || "" });
      }
    } catch (error) {
      aiWidgetFaceState = "error";
      aiWidgetMessages.push({ role: "assistant", content: error?.message || "I couldn’t finish that just now. Please try again." });
    } finally {
      aiWidgetBusy = false;
      aiWidgetActivity = "idle";
      aiWidgetActivityText = "";
      renderAiWidget();
    }
  }

  const AI_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
  const AI_TEXT_FILE_MAX_BYTES = 2 * 1024 * 1024;

  async function extractAiWidgetDocumentText(file) {
    if (!file || typeof file.size !== "number") throw new Error("The uploaded file could not be read.");
    if (file.size > AI_UPLOAD_MAX_BYTES) throw new Error("That file is too large. Please upload a document under 10 MB.");
    const name = String(file.name || "document");
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(name);
    const isDocx = /\.docx$/i.test(name) || file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const isTextLike = !isPdf && !isDocx;

    if (isTextLike && file.size > AI_TEXT_FILE_MAX_BYTES) {
      throw new Error("That text file is too large. Please upload a text document under 2 MB.");
    }

    let text = "";
    if (isPdf) {
      aiWidgetActivity = "reading";
      aiWidgetActivityText = "Opening " + name + "…";
      renderAiWidget();
      const pdfjs = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
      const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
      if (pdf.numPages > 100) {
        await pdf.destroy().catch(() => {});
        throw new Error("This PDF has more than 100 pages. Please split it into smaller documents.");
      }
      const pageTexts = [];
      let extractedChars = 0;
      try {
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
          aiWidgetActivityText = "Reading page " + pageNumber + " of " + pdf.numPages + "…";
          renderAiWidget();
          const page = await pdf.getPage(pageNumber);
          try {
            const content = await page.getTextContent();
            const pageText = content.items.map((item) => item.str || "").join(" ");
            extractedChars += pageText.length;
            pageTexts.push(pageText);
            if (extractedChars > AI_DOCUMENT_MAX_CHARS) {
              throw new Error("This document contains too much text to process reliably in one pass. Try splitting into smaller sections or paste key questions here.");
            }
          } finally {
            page.cleanup?.();
          }
        }
        text = pageTexts.join("\n\n");
      } finally {
        await pdf.destroy().catch(() => {});
      }
    } else if (isDocx) {
      aiWidgetActivity = "reading";
      aiWidgetActivityText = "Extracting text from " + name + "…";
      renderAiWidget();
      const mammothModule = await import("https://cdn.jsdelivr.net/npm/mammoth@1.9.0/+esm");
      const mammoth = mammothModule.default || mammothModule;
      const extracted = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      text = extracted.value || "";
    } else {
      aiWidgetActivity = "reading";
      aiWidgetActivityText = "Reading " + name + "…";
      renderAiWidget();
      text = await file.text();
    }

    text = String(text || "").replace(/\u0000/g, "").trim();
    if (!text) {
      const pdfHint = isPdf
        ? "That PDF appears to be image-based (scanned). Please upload a PDF with selectable/text-based content, or paste the questions here."
        : "That file appears to contain no readable text. Please try a different file or paste the questions here.";
      throw new Error(pdfHint);
    }
    if (text.length > AI_DOCUMENT_MAX_CHARS) {
      throw new Error("This document contains too much text to process reliably in one pass. Try splitting it into smaller sections, or paste the key questions here.");
    }
    return text;
  }
  async function uploadAiWidgetQuestions(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || aiWidgetBusy) return;
    const allowed = /\.(txt|json|csv|md|pdf|docx)$/i.test(file.name || "");
    if (!allowed) {
      aiWidgetMessages.push({ role: "assistant", content: "Please upload a TXT, PDF, DOCX, JSON, CSV or Markdown document." });
      renderAiWidget();
      return;
    }
    const message = "";
    const attachment = { name: file.name, type: file.type || "Document", sizeLabel: Math.max(1, Math.round(file.size / 1024)) + " KB", status: "reading" };
    const documentMessage = { role: "user", content: "Document uploaded", attachment };
    aiWidgetMessages.push(documentMessage);
    aiWidgetBusy = true;
    aiWidgetFaceState = "thinking";
    aiWidgetActivity = "reading";
    renderAiWidget();
    try {
      const extractedText = await extractAiWidgetDocumentText(file);
      // Keep source text only in this open browser session for follow-up turns.
      // The renderer ignores contextText, so the full document never appears in chat.
      const documentContext = "[Uploaded document: " + file.name + "]\n" + extractedText.slice(0, AI_DOCUMENT_MAX_CHARS);
      documentMessage.contextText = documentContext;
      aiWidgetActivity = "processing";
      aiWidgetActivityText = "Preparing your response…";
      attachment.status = "attached";
      renderAiWidget();
      await requestAiWidget(message, { name: file.name, type: file.type || "text/plain", text: documentContext }, true);
    } catch (error) {
      attachment.status = "failed";
      aiWidgetFaceState = "error";
      const errorMsg = error.message || "I couldn't read that document. Please try another file.";
      if (error.message && error.message.includes("too much text")) {
        aiWidgetMessages.push({ role: "assistant", content: errorMsg + " Try splitting the document into smaller sections, or paste the key questions here." });
      } else {
        aiWidgetMessages.push({ role: "assistant", content: errorMsg });
      }
      aiWidgetBusy = false;
      aiWidgetActivity = "idle";
      aiWidgetActivityText = "";
      renderAiWidget();
    }
  }
  async function saveAiWidgetQuiz() {
    if (!aiWidgetQuiz || !aiWidgetDurationChosen || aiWidgetBusy) return;
    const hasObjective = aiWidgetQuiz.questions.some((q) => q.type !== "theory");
    const hasTheory = aiWidgetQuiz.questions.some((q) => q.type === "theory");
    const objective = hasObjective ? aiWidgetDuration : 0;
    const theory = hasTheory ? aiWidgetDuration : 0;
    const title = $("aiWidgetTitle")?.value.trim() || aiWidgetQuiz.title;
    if (!title) return;
    aiWidgetBusy = true; aiWidgetActivity = "creating"; aiWidgetActivityText = "Saving your quiz to the dashboard…"; aiWidgetFaceState = "creating"; renderAiWidget();
    try {
      const result = await api("create_quiz", { title, course: aiWidgetQuiz.course, tags: aiWidgetQuiz.tags, questions: aiWidgetQuiz.questions, objectiveTimeLimitMinutes: objective, theoryTimeLimitMinutes: theory });
      aiWidgetFaceState = "success";
      aiWidgetMessages.push({ role: "assistant", content: "Your quiz has been created and added to your dashboard. Share code: " + result.shareCode + ". You can keep chatting or close this window and start using it." });
      aiWidgetQuiz = null; aiWidgetDurationChosen = false;
      await load();
    } catch (error) { aiWidgetFaceState = "error"; aiWidgetMessages.push({ role: "assistant", content: error.message || "I couldn’t save that quiz yet." }); }
    finally { aiWidgetBusy = false; aiWidgetActivity = "idle"; aiWidgetActivityText = ""; renderAiWidget(); }
  }
  function resetAiWidget() {
    aiWidgetMessages = [{ role: "assistant", content: "Hello" + (aiLearnerDisplayName ? " " + aiLearnerDisplayName : "") + "! 👋 What course or topic should we build a quiz around?" }];
    aiWidgetQuiz = null; aiWidgetDurationChosen = false; aiWidgetDuration = 30;
    renderAiWidget();
  }
  function extractJson(text) {
    let value = String(text || "").trim().replace(/^\uFEFF/, "");
    value = value.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
    const first = value.indexOf("{"), last = value.lastIndexOf("}");
    if (first < 0 || last <= first) throw new Error("I couldn't find a JSON quiz. Paste the complete JSON object.");
    try { return JSON.parse(value.slice(first, last + 1)); }
    catch (_e) { throw new Error("The JSON has a formatting error. Ask your AI to return valid JSON only, then paste it again."); }
  }
  function normalizeQuiz(raw) {
    if (!raw || !Array.isArray(raw.questions)) throw new Error("The quiz must contain a questions array.");
    if (raw.questions.length < 1 || raw.questions.length > 500) throw new Error("A quiz must contain between 1 and 500 questions.");
    const cleaned = [];
    const warnings = [];
    const pick = (object, keys) => {
      for (const key of keys) {
        if (object[key] !== undefined && object[key] !== null && String(object[key]).trim() !== "") return object[key];
      }
      return undefined;
    };
    raw.questions.forEach((q, index) => {
      try {
        if (!q || typeof q !== "object" || Array.isArray(q)) throw new Error("question must be an object");
        const questionText = pick(q, ["question", "text", "prompt"]);
        if (!String(questionText || "").trim()) throw new Error("missing question text");
        let type = String(q.type || "").trim().toLowerCase().replace(/[\s_-]/g, "");
        if (["multiplechoice", "mcq", "objective", "multiplechoicequestion"].includes(type)) type = "obj";
        if (["true/false", "truefalse", "trueorfalse", "tf"].includes(type)) type = "truefalse";
        if (["fillintheblank", "fillintheblanks", "fillblankquestion", "wordbank", "wordbankcompletion"].includes(type)) type = "fillblank";
        if (!["obj", "truefalse", "fillblank", "theory"].includes(type)) throw new Error("unsupported question type");
        const answerValue = pick(q, ["answer", "correct_answer", "correctAnswer", "correct answer", "correct_option", "correctOption"]);
        const explanation = String(pick(q, ["explanation", "reason", "solution"]) || "").trim();
        const item = { number: index + 1, type, question: String(questionText).trim(), answer: answerValue, explanation };
        if (type === "obj") {
          let opts = pick(q, ["options", "choices", "alternatives"]);
          if (Array.isArray(opts)) {
            const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
            opts = Object.fromEntries(opts.slice(0, 26).map((v, i) => [letters[i], String(v)]));
          }
          if (!opts || typeof opts !== "object" || Array.isArray(opts) || Object.keys(opts).length < 2) throw new Error("needs at least two options");
          const normalized = {};
          for (const [key, value] of Object.entries(opts)) {
            const letter = String(key).trim().toUpperCase().replace(/^OPTION\s+/i, "").replace(/[.)\s:]+$/, "");
            const text = String(value == null ? "" : value).trim();
            if (!/^[A-Z]$/.test(letter) || !text) throw new Error("options must use letters A–Z and contain text");
            if (Object.prototype.hasOwnProperty.call(normalized, letter)) throw new Error("contains duplicate option letters");
            normalized[letter] = text;
          }
          if (Object.keys(normalized).length < 2) throw new Error("needs at least two valid options");
          let answer = String(answerValue == null ? "" : answerValue).trim();
          const letterMatch = answer.toUpperCase().match(/^(?:OPTION\s+)?([A-Z])(?:[.)\s:,-]|$)/);
          if (letterMatch) answer = letterMatch[1];
          else {
            const textMatch = Object.entries(normalized).find(([, value]) => value.toLowerCase() === answer.toLowerCase());
            if (textMatch) answer = textMatch[0];
            else if (/^\d+$/.test(answer)) answer = Object.keys(normalized)[Number(answer) - 1] || answer;
          }
          answer = answer.toUpperCase();
          if (!Object.prototype.hasOwnProperty.call(normalized, answer)) throw new Error("answer does not match an option");
          item.options = normalized;
          item.answer = answer;
        } else if (type === "truefalse") {
          const answer = typeof answerValue === "boolean" ? String(answerValue) : String(answerValue || "").trim().toLowerCase();
          item.answer = answer;
          if (!["true", "false"].includes(answer)) throw new Error("answer must be true or false");
        } else if (type === "fillblank") {
          const accepted = Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers : [answerValue];
          const acceptedAnswers = [...new Set(accepted.map((value) => String(value ?? "").trim()).filter(Boolean))].slice(0, 10);
          if (!acceptedAnswers.length) throw new Error("missing exact fill-in answer");
          item.answer = acceptedAnswers[0];
          item.acceptedAnswers = acceptedAnswers;
          if (Array.isArray(q.options) && q.options.length) {
            const options = [...new Set(q.options.map((value) => String(value).trim()).filter(Boolean))].slice(0, 26);
            if (options.length < 2 || !options.some((value) => value.toLowerCase() === acceptedAnswers[0].toLowerCase())) throw new Error("invalid word-bank options");
            item.options = options;
          }
        } else {
          item.answer = String(pick(q, ["answer", "model_answer", "modelAnswer", "sample_answer", "sampleAnswer", "solution"]) || "").trim();
          if (!item.answer) throw new Error("missing model answer");
          item.explanation = "";
        }
        cleaned.push(item);
      } catch (error) {
        warnings.push("Question " + (index + 1) + ": " + error.message);
      }
    });
    if (!cleaned.length) throw new Error("None of the questions passed validation. " + warnings.slice(0, 4).join("; "));
    const ordered = cleaned.filter((q) => q.type !== "theory").concat(cleaned.filter((q) => q.type === "theory"));
    ordered.forEach((q, i) => q.number = i + 1);
    const rawTags = Array.isArray(raw.tags) ? raw.tags : Array.isArray(raw.topics) ? raw.topics : [];
    const tags = [...new Set(rawTags.map((tag) => String(tag).trim()).filter(Boolean).map((tag) => tag.slice(0, 30)))].slice(0, 10);
    return { title: String(raw.title || raw.name || "").trim(), course: String(raw.course || raw.programme || raw.program || "").trim(), tags, questions: ordered, warnings };
  }
  async function saveQuiz(event) {
    event.preventDefault();
    const msg = $("cloudManualMessage") || $("cloudFormMessage");
    const timerSetup = $("cloudManualTimerSetup") || $("cloudTimerSetup");
    try {
      let rawText = $("cloudJson").value;
      const file = $("cloudFile").files[0];
      if (file) rawText = await file.text();
      const parsed = normalizeQuiz(extractJson(rawText));
      const title = $("cloudManualTitle")?.value.trim() || $("cloudTitle")?.value.trim() || parsed.title;
      if (!title) throw new Error("Enter a quiz title.");
      if (!parsed.course) throw new Error("The AI output must include a course or subject in the course field.");
      const hasObjective = parsed.questions.some((q) => q.type !== "theory");
      const hasTheory = parsed.questions.some((q) => q.type === "theory");
      pendingQuiz = { title, course: parsed.course, tags: parsed.tags, questions: parsed.questions, warnings: parsed.warnings };
      let fields = '<h3>Step 3 · Set the time limit</h3><p class="muted small">The timer starts only when you start the quiz. You can leave and resume later.</p>';
      if (hasObjective) fields += '<label for="cloudObjTime">Objective time (minutes)</label><input id="cloudObjTime" type="number" min="1" max="1440" value="30" required>';
      if (hasTheory) fields += '<label for="cloudTheoryTime">Theory time (minutes)</label><input id="cloudTheoryTime" type="number" min="1" max="1440" value="30" required>';
      if (hasObjective && hasTheory) fields += '<p class="muted small">Objective and theory have separate timers. Objective comes first.</p>';
      fields += '<button class="primary" type="button" data-cloud="save-validated">Save quiz to my dashboard</button>';
      timerSetup.innerHTML = fields;
      timerSetup.classList.remove("hidden");
      msg.classList.remove("error");
      msg.textContent = "Validated " + parsed.questions.length + " question(s)." +
        (parsed.warnings.length ? " Skipped " + parsed.warnings.length + " invalid question(s): " + parsed.warnings.slice(0,4).join("; ") : " All questions are ready.");
    } catch (error) {
      pendingQuiz = null;
      timerSetup.classList.add("hidden");
      if (msg) { msg.textContent = error.message; msg.classList.add("error"); }
    }
  }
  async function createValidatedQuiz() {
    if (!pendingQuiz) throw new Error("Validate the questions again before saving.");
    const hasObjective = pendingQuiz.questions.some((q) => q.type !== "theory");
    const hasTheory = pendingQuiz.questions.some((q) => q.type === "theory");
    const objectiveMinutes = hasObjective ? Math.floor(Number($("cloudObjTime").value)) : 0;
    const theoryMinutes = hasTheory ? Math.floor(Number($("cloudTheoryTime").value)) : 0;
    if ((hasObjective && (!Number.isInteger(objectiveMinutes) || objectiveMinutes < 1)) ||
        (hasTheory && (!Number.isInteger(theoryMinutes) || theoryMinutes < 1))) {
      throw new Error("Enter at least 1 minute for each section in this quiz.");
    }
    if (objectiveMinutes + theoryMinutes > 1440) throw new Error("The combined time limit cannot exceed 1,440 minutes.");
    const title = $("cloudTitle")?.value.trim() || $("cloudManualTitle")?.value.trim() || pendingQuiz.title;
    const course = pendingQuiz.course;
    const result = await api("create_quiz", {
      title, course, tags: pendingQuiz.tags, questions: pendingQuiz.questions,
      objectiveTimeLimitMinutes: objectiveMinutes, theoryTimeLimitMinutes: theoryMinutes,
    });
    const saved = pendingQuiz;
    pendingQuiz = null;
    alert("Quiz saved with " + saved.questions.length + " valid questions. Your share code is " + result.shareCode +
      (saved.warnings.length ? "\\n\\nSkipped " + saved.warnings.length + " question(s):\\n" + saved.warnings.slice(0,6).join("\\n") : ""));
    await load();
    window.go("dashboard");
  }
  async function importCode() {
    const code = ($("cloudCode")?.value || "").trim();
    try { await api("import_code", { code }); await load(); showMessage("Quiz added to your dashboard."); }
    catch (error) { showMessage(error.message, true); }
  }
  function renderRunner() {
    const host = $("content");
    if (!host || !active) return;
    const q = active.questions[current];
    const total = active.questions.length;
    const answered = Object.keys(answers).length;
    const sectionLabel = section === "theory" ? "Theory section" : "Objective section";
    let html = '<div class="cloud-page cloud-runner-page"><div class="cloud-runner-top"><button data-cloud="pause">← Save and exit</button><div><b>' + esc(active.title) + '</b><span class="cloud-timer-section">' + sectionLabel + '</span><span id="cloudTimer">' + fmtTime(remaining) + '</span></div><button class="sync-button is-synced" data-cloud="sync-now" aria-label="Progress synced">Synced</button></div>';
    html += '<div class="assessment-progress"><span style="width:' + ((current+1)/total*100) + '%"></span></div><p class="muted small">Question ' + (current+1) + ' of ' + total + ' · ' + answered + ' answered</p>';
    html += '<article class="card cloud-question"><span class="status">' + esc(q.type === "theory" ? "Theory" : q.type === "truefalse" ? "True or false" : q.type === "fillblank" ? (Array.isArray(q.options) ? "Choose from the word bank" : "Fill in the blank") : "Multiple choice") + '</span><h2>' + esc(q.question) + '</h2>';
    if (q.type === "obj") {
      for (const [key,value] of Object.entries(q.options)) { const selected = answers[String(q.number)] === key; html += '<label class="cloud-option' + (selected ? ' selected' : '') + '"><input type="radio" name="cloudAnswer" value="' + esc(key) + '" ' + (selected ? "checked" : "") + '><span class="cloud-option-text"><b>' + esc(key) + '.</b> ' + esc(value) + '</span></label>'; }
    } else if (q.type === "truefalse") {
      for (const value of ["true","false"]) { const selected = answers[String(q.number)] === value; html += '<label class="cloud-option' + (selected ? ' selected' : '') + '"><input type="radio" name="cloudAnswer" value="' + value + '" ' + (selected ? "checked" : "") + '><span class="cloud-option-text">' + (value === "true" ? "True" : "False") + '</span></label>'; }
    } else if (q.type === "fillblank") {
      const given = answers[String(q.number)] || "";
      if (Array.isArray(q.options) && q.options.length) {
        html += '<label class="cloud-fillblank-label" for="cloudFillAnswer">Choose the missing word</label><select id="cloudFillAnswer" name="cloudAnswer" class="cloud-fillblank-input"><option value="">Choose an answer…</option>' + q.options.map((option) => '<option value="' + esc(option) + '" ' + (given === option ? "selected" : "") + '>' + esc(option) + '</option>').join("") + '</select>';
      } else {
        html += '<label class="cloud-fillblank-label" for="cloudFillAnswer">Your answer</label><input id="cloudFillAnswer" name="cloudAnswer" class="cloud-fillblank-input" type="text" autocomplete="off" value="' + esc(given) + '" placeholder="Type the missing answer…">';
      }
    } else {
      html += '<p class="muted">Think through your answer or write it on paper. The model answer will be available after you submit.</p>';
    }
    html += '<div class="actions cloud-runner-actions"><button data-cloud="previous" ' + (current === 0 ? "disabled" : "") + '>Previous</button><div class="cloud-runner-forward"><button data-cloud="skip">Skip</button><button class="primary" data-cloud="next">' + (current === total-1 ? "Submit quiz" : "Next") + '</button></div></div></article></div>';
    host.innerHTML = html;
    runnerEntryDirection = null;
  }
  function renderCheckpoint(data) {
    const host = $("content");
    if (!host || !data) return;
    host.innerHTML = '<div class="cloud-page"><div class="card cloud-result ' + (data.perfect ? "cloud-perfect" : "") + '><span class="status">' + esc(data.heading || "Objective checkpoint") + '</span><h1>' + esc(data.scoreLine || (data.score + " / " + data.total + " correct")) + '</h1><p class="cloud-level">' + esc(data.level || "") + '</p><p>' + esc(data.message || "") + '</p><button class="primary" data-cloud="continue">' + esc(data.nextLabel || "Continue quiz") + '</button></div></div>';
  }
  function fmtTime(sec) { return Math.floor(Math.max(0,sec)/60) + ":" + String(Math.max(0,sec)%60).padStart(2,"0"); }
  function saveLocalProgress() {
    if (!active || active.status === "completed") return null;
    if (!checkpointPaused) remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (section === "objective") remainingObjective = remaining; else remainingTheory = remaining;
    active.remaining_seconds = remaining;
    active.started_at = active.started_at || new Date().toISOString();
    const payload = {
      quizId: active.id, currentQuestion: current, currentSection: section,
      answers: checkpointPaused && checkpointState ? { ...answers, __assessment_checkpoint: checkpointState } : answers,
      remainingSeconds: remaining, remainingObjectiveSeconds: remainingObjective,
      remainingTheorySeconds: remainingTheory, startedAt: active.started_at,
    };
    return { payload, draft: writeProgressDraft(payload, active.progress_revision) };
  }
  async function handleUnavailableQuiz(quizId) {
    if (!quizId || unavailableQuizIds.has(quizId)) return;
    unavailableQuizIds.add(quizId);
    clearInterval(timer); timer = null;
    clearInterval(accessCheckTimer); accessCheckTimer = null;
    if (active && active.id === quizId) active = null;
    clearProgressDraft(quizId);
    checkpointState = null;
    checkpointPaused = false;
    checkpointFinal = false;
    objectiveTimedOut = false;
    try {
      window.go("dashboard");
      await load();
      showMessage("This quiz is no longer available. Its owner may have deleted it.", true);
    } catch (_error) {
      const host = $("cloudQuizPanel");
      if (host) host.innerHTML = '<section class="cloud-section"><div class="cloud-empty"><h3>This quiz is no longer available</h3><p>Its owner may have deleted it. Refresh to sync your dashboard.</p><button class="primary" data-cloud="refresh" type="button">Refresh dashboard</button></div></section>';
    }
  }
  function startAccessChecks() {
    clearInterval(accessCheckTimer);
    accessCheckTimer = setInterval(async () => {
      if (!active) { clearInterval(accessCheckTimer); accessCheckTimer = null; return; }
      const quizId = active.id;
      try {
        await api("verify_quiz", { quizId });
      } catch (error) {
        if (error.status === 410) await handleUnavailableQuiz(quizId);
        else console.warn("Quiz availability check failed temporarily; keeping the current in-memory session:", error);
      }
    }, 15000);
  }
  async function saveProgress() {
    if (!active || active.status === "completed") return;
    while (savePromise) { try { await savePromise; } catch (_error) {} }
    if (!active) return;
    const local = saveLocalProgress();
    if (!local) return;
    const payload = local.payload;
    const draft = local.draft;
    const performSave = async (baseRevision) => {
      const request = api("save_progress", { ...payload, baseRevision });
      savePromise = request;
      try { return await request; }
      finally { if (savePromise === request) savePromise = null; }
    };
    try {
      let result;
      try { result = await performSave(Number(active.progress_revision || 0)); }
      catch (error) {
        updateServerClock(error.details && error.details.serverNow);
        const remote = error.details && error.details.serverProgress;
        if (error.status !== 409 || !remote) throw error;
        if (remote.status === "completed") {
          applyServerProgress(remote);
          clearProgressDraft(active.id, draft.updatedAt);
          lastSavedAt = Date.now();
          return;
        }
        if (Date.parse(draft.updatedAt) > Date.parse(remote.updated_at || 0)) {
          active.progress_revision = Number(remote.progress_revision || 0);
          result = await performSave(active.progress_revision);
        } else {
          applyServerProgress(remote);
          clearProgressDraft(active.id, draft.updatedAt);
          if (checkpointPaused && checkpointState) renderCheckpoint(checkpointState);
          else renderRunner();
          lastSavedAt = Date.now();
          return;
        }
      }
      updateServerClock(result.serverNow);
      active.progress_revision = Number(result.progressRevision || active.progress_revision || 0);
      active.updated_at = result.updatedAt || active.updated_at;
      clearProgressDraft(active.id, draft.updatedAt);
      lastSavedAt = Date.now();
      updateSyncButtons("synced", 0);
    } catch (error) {
      updateSyncButtons("dirty", 10);
      if (error.status === 410 && active) await handleUnavailableQuiz(active.id);
      throw error;
    }
  }
  async function startQuiz(q) {
    syncButtonProgress = 0;
    updateSyncButtons("clean", 0);
    active = q; current = Number(q.current_question || 0);
    active.progress_revision = Number(q.progress_revision || 0);
    const draft = readProgressDraft(q.id);
    if (draft && draft.payload && (Number(draft.baseRevision || 0) === Number(q.progress_revision || 0) || Date.parse(draft.updatedAt || 0) > Date.parse(q.updated_at || 0))) {
      Object.assign(q, { answers:draft.payload.answers, current_question:draft.payload.currentQuestion, current_section:draft.payload.currentSection,
        remaining_seconds:draft.payload.remainingSeconds, remaining_objective_seconds:draft.payload.remainingObjectiveSeconds,
        remaining_theory_seconds:draft.payload.remainingTheorySeconds, status:"in_progress", progress_revision:draft.baseRevision });
      active.progress_revision = Number(draft.baseRevision || 0);
    } else if (draft) clearProgressDraft(q.id);
    const wasInProgress = q.status === "in_progress";
    answers = { ...(q.answers || {}) };
    const savedCheckpoint = answers.__assessment_checkpoint;
    delete answers.__assessment_checkpoint;
    checkpointState = wasInProgress && savedCheckpoint && typeof savedCheckpoint === "object" ? savedCheckpoint : null;
    checkpointFinal = !!(checkpointState && checkpointState.final);
    objectiveTimedOut = !!(checkpointState && checkpointState.timeout);
    active.started_at = active.started_at || new Date().toISOString();
    const objectiveCount = q.questions.filter((item) => item.type !== "theory").length;
    remainingObjective = wasInProgress ? Number(q.remaining_objective_seconds ?? q.objective_time_limit_seconds ?? q.time_limit_seconds) : Number(q.objective_time_limit_seconds ?? q.time_limit_seconds);
    remainingTheory = wasInProgress ? Number(q.remaining_theory_seconds ?? q.theory_time_limit_seconds ?? 0) : Number(q.theory_time_limit_seconds || 0);
    checkpointPaused = !!checkpointState;
    section = objectiveCount > 0 && current >= objectiveCount && remainingTheory > 0
      ? "theory"
      : (q.current_section || (objectiveCount > 0 && current < objectiveCount ? "objective" : "theory"));
    if (section === "objective" && remainingObjective <= 0 && remainingTheory > 0) {
      section = "theory";
      current = objectiveCount;
    }
    remaining = section === "objective" ? remainingObjective : remainingTheory;
    if (checkpointPaused && checkpointState) { renderCheckpoint(checkpointState); return; }
    if (wasInProgress && remaining <= 0) {
      await saveProgress();
      const result = await api("complete_quiz", { quizId:q.id, baseRevision:Number(active.progress_revision || 0), answers, remainingSeconds:0, remainingObjectiveSeconds:remainingObjective, remainingTheorySeconds:remainingTheory });
      active = null;
      await load();
      renderResult(q, result, answers);
      return;
    }
    deadline = Date.now() + remaining * 1000;
    await saveProgress();
    if (!active) return;
    renderRunner();
    startTimer();
    startAccessChecks();
  }
  function startTimer() {
    clearInterval(timer);
    timer = setInterval(async () => {
      if (!active) return;
      remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      const label = $("cloudTimer");
      if (label) label.textContent = fmtTime(remaining);
      if (Date.now() - lastLocalSavedAt > 15000) { saveLocalProgress(); lastLocalSavedAt = Date.now(); }
      if (remaining <= 0) {
        if (section === "objective" && remainingTheory > 0) finishObjectiveSection();
        else finishQuiz();
      }
    }, 1000);
  }
  async function pauseQuiz() {
    if (!active) return;
    clearInterval(timer); timer = null;
    try {
      await saveProgress();
      clearInterval(accessCheckTimer); accessCheckTimer = null;
      active = null;
      window.go("dashboard");
      await load();
    } catch (error) {
      if (error.status === 410) {
        if (active) await handleUnavailableQuiz(active.id);
        return;
      }
      deadline = Date.now() + remaining * 1000;
      startTimer();
      alert("Your progress was not confirmed by the server, so the quiz is still open. Check your connection and try again. " + error.message);
    }
  }
  async function finishObjectiveSection() {
    if (!active || section !== "objective" || remainingTheory <= 0) return;
    clearInterval(timer); timer = null;
    remaining = 0;
    remainingObjective = 0;
    const objectiveCount = active.questions.filter((item) => item.type !== "theory").length;
    let score = 0;
    for (let i = 0; i < objectiveCount; i++) {
      const item = active.questions[i];
      const given = answers[String(item.number)];
      const correct = item.type === "obj"
        ? String(given || "").toUpperCase() === String(item.answer).toUpperCase()
        : item.type === "truefalse" && String(given).toLowerCase() === String(item.answer).toLowerCase();
      if (correct) score++;
    }
    current = objectiveCount;
    section = "theory";
    remaining = remainingTheory;
    checkpointPaused = true;
    objectiveTimedOut = true;
    deadline = Date.now() + remainingTheory * 1000;
    const ratio = score / objectiveCount;
    const level = ratio >= 1 ? "ELITE" : ratio >= .8 ? "STRONG" : ratio >= .6 ? "SOLID" : ratio >= .4 ? "DEVELOPING" : "REVIEW NEEDED";
    const message = level === "ELITE" ? "Perfect run. Elite level." : level === "STRONG" ? "Strong work. Keep the pressure on." : level === "SOLID" ? "Good progress. Tighten the weak spots." : level === "DEVELOPING" ? "You found some gaps. Fix them." : "Review this section carefully.";
    const host = $("content");
    checkpointState = {
      timeout: true, start: 0, end: Math.max(0, objectiveCount - 1),
      score: score, total: objectiveCount, heading: "Objective time ended",
      scoreLine: score + " / " + objectiveCount, level: level,
      message: message + " The objective timer has ended. Your answers are saved. You can now move to theory.",
      nextLabel: "Start theory section", perfect: score === objectiveCount
    };
    checkpointPaused = true;
    await saveProgress();
    renderCheckpoint(checkpointState);
  }
  async function finishQuiz() {
    if (!active) return;
    clearInterval(timer); timer = null;
    if (!checkpointPaused) remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    try {
      if (section === "objective") remainingObjective = remaining; else remainingTheory = remaining;
      checkpointPaused = false;
      await saveProgress();
      lastResult = await api("complete_quiz", {
        quizId: active.id, baseRevision:Number(active.progress_revision || 0), answers, remainingSeconds: remaining,
        remainingObjectiveSeconds: remainingObjective, remainingTheorySeconds: remainingTheory,
      });
      const finished = active;
      clearInterval(accessCheckTimer); accessCheckTimer = null;
      active = null;
      await load();
      renderResult(finished, lastResult, answers);
    } catch (error) {
      if (error.status === 410) {
        if (active) await handleUnavailableQuiz(active.id);
        return;
      }
      alert(error.message);
    }
  }
  function renderResult(q, result, submitted) {
    const host = $("content");
    const score = result.gradedCount ? result.score + " / " + result.gradedCount : "Theory submitted";
    host.innerHTML = '<div class="cloud-page"><div class="card cloud-result"><span class="status completed">Completed</span><h1>Quiz submitted</h1><div class="cloud-big-score">' + esc(score) + '</div>' + (result.percentage == null ? '<p>Theory answers are ready for review.</p>' : '<p>' + result.percentage + '%</p>') + '<div class="actions"><button class="primary" data-cloud="review-result" data-id="' + esc(q.id) + '">Review answers</button><button data-cloud="back">Dashboard</button></div></div></div>';
    window.__lastCloudReview = { quiz:q, answers:submitted };
  }
  async function reviewQuiz(id, attemptId) {
    const q = quizzes.find((x) => x.id === id);
    if (!q) return;
    const history = await api("list_attempts", { quizId:id });
    const attempt = attemptId ? history.attempts.find((a) => a.id === attemptId) : history.attempts[0];
    const answers = attempt?.answers || q.answers || {};
    const questions = attempt?.questions_snapshot || q.questions;
    const host = $("content");
    let html = '<div class="cloud-page"><button class="text-link" data-cloud="back">← Dashboard</button><h1>' + esc(q.title) + '</h1><p class="muted">Review the correct answers and explanations.</p>';
    questions.forEach((item) => {
      const given = answers[String(item.number)];
      let correct = item.type === "obj" ? item.answer + ". " + item.options[item.answer] : item.type === "truefalse" ? item.answer.toUpperCase() : item.type === "fillblank" ? (Array.isArray(item.acceptedAnswers) ? item.acceptedAnswers : [item.answer]).join(" / ") : item.answer;
      let selected = item.type === "obj" ? (given ? given + ". " + item.options[given] : "Unanswered") : given == null ? "Unanswered" : String(given);
      const isCorrect = item.type === "theory" ? null : item.type === "fillblank" ? (Array.isArray(item.acceptedAnswers) ? item.acceptedAnswers : [item.answer]).some((accepted) => String(given ?? "").trim().toLowerCase() === String(accepted ?? "").trim().toLowerCase()) : String(given ?? "").trim().toLowerCase() === String(item.answer).toLowerCase();
      html += '<article class="card cloud-review-q"><h3>' + item.number + '. ' + esc(item.question) + '</h3><p><b>Your answer:</b> ' + esc(selected) + '</p><p><b>' + (item.type === "theory" ? "Model answer:" : "Correct answer:") + '</b> ' + esc(correct) + '</p>';
      if (item.explanation) html += '<p class="muted">' + esc(item.explanation) + '</p>';
      if (isCorrect !== null) html += '<span class="cloud-status ' + (isCorrect ? "completed" : "pending") + '">' + (isCorrect ? "Correct" : "Incorrect") + '</span>';
      html += '</article>';
    });
    html += '</div>'; host.innerHTML = html;
  }
  async function handleAction(button) {
    const action = button.dataset.cloud;
    const card = button.closest("[data-quiz-id]");
    const quiz = card ? quizzes.find((q) => q.id === card.dataset.quizId) : null;
    try {
      if (action === "add") return addPage();
      if (action === "assistant-reset") return assistantReset();
      if (action === "save-validated") return createValidatedQuiz();
      if (action === "settings") { window.go("settings"); return; }
      if (action === "back") { window.go("dashboard"); await load(); return; }
      if (action === "copy-instructions") { await navigator.clipboard.writeText(instructions); button.textContent = "Copied"; return; }
      if (action === "download-instructions") {
        const blob = new Blob([instructions], { type:"text/plain" }); const url = URL.createObjectURL(blob);
        const a = document.createElement("a"); a.href=url; a.download="quiz-generation-instructions.txt"; a.click(); URL.revokeObjectURL(url); return;
      }
      if (action === "import") return importCode();
      if (action === "clear-data") {
        if (!confirm("This permanently deletes every quiz, saved answer and attempt from your account. Continue?")) return;
        await api("clear_data", { confirm:"CLEAR" });
        for (let i = localStorage.length - 1; i >= 0; i--) { const key = localStorage.key(i); if (key && key.startsWith(draftPrefix())) localStorage.removeItem(key); }
        await load();
        showMessage("Your quiz data has been cleared.");
        return;
      }
      if (action === "delete-account") {
        const confirmation = prompt('Type DELETE to permanently remove your account and all its data.');
        if (confirmation !== "DELETE") return;
        await window.assessmentAccountRequest("delete_account", { confirm:"DELETE" });
        for (let i = localStorage.length - 1; i >= 0; i--) { const key = localStorage.key(i); if (key && key.startsWith(draftPrefix())) localStorage.removeItem(key); }
        ["as_user","as_user_id","as_user_email","as_user_contact_email","as_user_username","as_access_token","as_refresh_token","as_token_expiry"].forEach((k) => localStorage.removeItem(k));
        location.reload();
        return;
      }
      if (action === "refresh") return load();
      if (action === "sync-now") {
        if (syncInProgress) return;
        syncInProgress = true; updateSyncButtons("syncing", syncButtonProgress);
        document.querySelectorAll('[data-cloud="sync-now"]').forEach((item) => { item.disabled = true; });
        try {
          if (active) await saveProgress();
          else await load();
          syncButtonProgress = 0;
          updateSyncButtons("synced", 0);
        } finally {
          syncInProgress = false;
          document.querySelectorAll('[data-cloud="sync-now"]').forEach((item) => { item.disabled = false; });
        }
        return;
      }
      if (action === "start" && quiz) return startQuiz(quiz);
      if (action === "retake" && quiz) { await api("reset_quiz", { quizId:quiz.id }); clearProgressDraft(quiz.id); await load(); return startQuiz(quizzes.find((q) => q.id === quiz.id)); }
      if (action === "reset-progress" && quiz) {
        if (!confirm("Reset this quiz? Your saved answers and progress will be cleared, but the quiz will stay in your dashboard.")) return;
        await api("reset_quiz", { quizId:quiz.id });
        clearProgressDraft(quiz.id);
        await load();
        showMessage("Progress cleared. The quiz is ready to start again.");
        return;
      }
      if (action === "delete" && quiz) { if (!confirm("Delete this quiz from your dashboard?")) return; await api("delete_quiz", { quizId:quiz.id }); clearProgressDraft(quiz.id); await load(); return; }
      if (action === "copy" && quiz) {
        await api("verify_quiz", { quizId:quiz.id });
        await navigator.clipboard.writeText(button.dataset.code);
        button.textContent = "Copied";
        return;
      }
      if (action === "export-quiz" && quiz) {
        await api("verify_quiz", { quizId:quiz.id });
        const payload = { title:quiz.title, course:quiz.course || "", tags:quiz.tags || [], questions:quiz.questions };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type:"application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = (String(quiz.title || "quiz").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"") || "quiz") + ".json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
      if (action === "answers" && quiz) return reviewQuiz(quiz.id);
      if (action === "history" && quiz) return showHistory(quiz.id);
      if (action === "history-review") {
        const quiz = quizzes.find((item) => item.id === window.__cloudHistoryQuizId);
        if (quiz) return reviewQuiz(quiz.id, button.dataset.attemptId);
      }
      if (action === "review-result" && window.__lastCloudReview) return reviewQuiz(button.dataset.id);
      if (action === "pause") return pauseQuiz();
      if (action === "previous" && active) { current = Math.max(0,current-1); saveLocalProgress(); renderRunner(); return; }
      if ((action === "next" || action === "skip") && active) {
        const objectiveTotalForAnimation = active.questions.filter((item) => item.type !== "theory").length;
        const isCheckpointTransition = current + 1 === objectiveTotalForAnimation;

        const checked = action === "skip" ? null : document.querySelector('input[name="cloudAnswer"]:checked');
        if (checked) answers[String(active.questions[current].number)] = checked.value;
        if (action === "skip") delete answers[String(active.questions[current].number)];
        const lastQuestion = current === active.questions.length - 1;
        const objectiveCount = active.questions.filter((item) => item.type !== "theory").length;
        const objectiveBoundary = objectiveCount > 0 && current + 1 === objectiveCount;
        const checkpointDue = objectiveCount > 0 && objectiveBoundary;
        if (lastQuestion && !checkpointDue) return finishQuiz();
        if (checkpointDue) {
          const batchStart = Math.floor(current / 10) * 10;
          const batchEnd = current;
          let batchScore = 0;
          for (let i = batchStart; i <= batchEnd; i++) {
            const item = active.questions[i];
            const given = answers[String(item.number)];
            const correct = item.type === "obj"
              ? String(given || "").toUpperCase() === String(item.answer).toUpperCase()
              : item.type === "truefalse" && String(given).toLowerCase() === String(item.answer).toLowerCase();
            if (correct) batchScore++;
          }
          checkpointFinal = lastQuestion;
          if (!lastQuestion) current++;
          remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
          if (section === "objective") remainingObjective = remaining;
          else remainingTheory = remaining;
          deadline = Date.now() + remaining * 1000;
          clearInterval(timer); timer = null;
          checkpointPaused = true;
          const batchCount = batchEnd - batchStart + 1;
          const host = $("content");
          const perfect = batchScore === batchCount;
          const ratio = batchScore / batchCount;
          const level = ratio >= 1 ? "ELITE" : ratio >= .8 ? "STRONG" : ratio >= .6 ? "SOLID" : ratio >= .4 ? "DEVELOPING" : "REVIEW NEEDED";
          const levelMessage = level === "ELITE" ? "Perfect run. Elite level." : level === "STRONG" ? "Strong work. Keep the pressure on." : level === "SOLID" ? "Good progress. Tighten the weak spots." : level === "DEVELOPING" ? "You found some gaps. Fix them." : "Review this block carefully before the next round.";
          const hasTheory = objectiveCount < active.questions.length;
          let heading = "Objective checkpoint";
          let scoreLine = batchScore + " / " + batchCount + " correct";
          let detailLine = levelMessage;
          let nextLabel = lastQuestion ? "View final result" : "Continue quiz";
          if (objectiveBoundary) {
            let totalObjectiveScore = 0;
            for (let i = 0; i < objectiveCount; i++) {
              const item = active.questions[i];
              const given = answers[String(item.number)];
              const correct = item.type === "obj"
                ? String(given || "").toUpperCase() === String(item.answer).toUpperCase()
                : item.type === "truefalse" && String(given).toLowerCase() === String(item.answer).toLowerCase();
              if (correct) totalObjectiveScore++;
            }
            heading = "Objective section complete";
            scoreLine = "Objective score: " + totalObjectiveScore + " / " + objectiveCount;
            const overallRatio = totalObjectiveScore / objectiveCount;
            const overallLevel = overallRatio >= 1 ? "ELITE" : overallRatio >= .8 ? "STRONG" : overallRatio >= .6 ? "SOLID" : overallRatio >= .4 ? "DEVELOPING" : "REVIEW NEEDED";
            const overallMessage = overallLevel === "ELITE" ? "Perfect run. Elite level." : overallLevel === "STRONG" ? "Strong work. Keep the pressure on." : overallLevel === "SOLID" ? "Good progress. Tighten the weak spots." : overallLevel === "DEVELOPING" ? "You found some gaps. Fix them." : "Review this section carefully.";
            detailLine = overallMessage + " Final batch: " + batchScore + " / " + batchCount + ".";
            nextLabel = hasTheory ? "Start theory section" : "View final result";
          }
          const displayedLevel = objectiveBoundary ? (function(){let total=0;for(let i=0;i<objectiveCount;i++){const item=active.questions[i];const given=answers[String(item.number)];if(item.type==="obj"?String(given||"").toUpperCase()===String(item.answer).toUpperCase():item.type==="truefalse"&&String(given).toLowerCase()===String(item.answer).toLowerCase())total++;}const ratio=total/objectiveCount;return ratio>=1?"ELITE":ratio>=.8?"STRONG":ratio>=.6?"SOLID":ratio>=.4?"DEVELOPING":"REVIEW NEEDED";})() : level;
          checkpointState = {
            start: batchStart, end: batchEnd, final: lastQuestion,
            objectiveBoundary: objectiveBoundary, score: batchScore, total: batchCount,
            heading: heading, scoreLine: scoreLine, level: displayedLevel,
            message: detailLine, nextLabel: nextLabel, perfect: perfect
          };
          checkpointPaused = true;
          await saveProgress();
          renderCheckpoint(checkpointState);
          return;
        }
        current++;
        saveLocalProgress();
        renderRunner();
        markProgressDirty();
        return;
      }
      if (action === "continue" && active) {
        if (checkpointFinal || (checkpointState && checkpointState.final)) {
          checkpointFinal = false;
          checkpointState = null;
          checkpointPaused = false;
          remaining = section === "objective" ? remainingObjective : remainingTheory;
          deadline = Date.now() + remaining * 1000;
          saveLocalProgress();
          return finishQuiz();
        }
        checkpointState = null;
        if (objectiveTimedOut) {
          objectiveTimedOut = false;
          checkpointPaused = false;
          section = "theory";
          remaining = remainingTheory;
          deadline = Date.now() + remaining * 1000;
          saveLocalProgress();
          renderRunner(); startTimer(); return;
        }
        checkpointPaused = false;
        const objectiveCount = active.questions.filter((item) => item.type !== "theory").length;
        if (section === "objective" && current >= objectiveCount && remainingTheory > 0) {
          section = "theory";
          remaining = remainingTheory;
        } else {
          remaining = section === "objective" ? remainingObjective : remainingTheory;
        }
        deadline = Date.now() + remaining * 1000;
        saveLocalProgress();
        renderRunner(); startTimer(); return;
      }
    } catch (error) {
      if (error.status === 410) {
        const quizId = active?.id || quiz?.id;
        if (quizId) await handleUnavailableQuiz(quizId);
      } else alert(error.message);
    }
  }
  document.addEventListener("click", (event) => {
    const widgetButton = event.target.closest("[data-ai-widget]");
    if (widgetButton) {
      const action = widgetButton.dataset.aiWidget;
      if (action === "toggle") { aiWidgetOpen = !aiWidgetOpen; aiWidgetFaceState = aiWidgetOpen ? "attentive" : "idle"; }
      if (action === "close") { aiWidgetOpen = false; aiWidgetFaceState = "idle"; }
      if (action === "save") { saveAiWidgetQuiz().catch((error) => alert(error.message)); return; }
      if (action === "duration") {
        const hours = Math.max(0, Math.min(24, Math.floor(Number($("aiWidgetHours")?.value) || 0)));
        const minutes = Math.max(0, Math.min(59, Math.floor(Number($("aiWidgetMinutes")?.value) || 0)));
        const totalMinutes = hours * 60 + minutes;
        const hasObjective = aiWidgetQuiz?.questions.some((q) => q.type !== "theory");
        const hasTheory = aiWidgetQuiz?.questions.some((q) => q.type === "theory");
        const maxMinutes = hasObjective && hasTheory ? 720 : 1440;
        if (!totalMinutes || totalMinutes > maxMinutes) {
          aiWidgetMessages.push({ role: "assistant", content: "Please choose a duration between 1 minute and " + (maxMinutes / 60) + " hours for each applicable section." });
          renderAiWidget(); return;
        }
        aiWidgetDuration = totalMinutes;
        aiWidgetDurationChosen = true;
        aiWidgetMessages.push({ role: "assistant", content: "Time limit set to " + (hours ? hours + " hour" + (hours === 1 ? "" : "s") : "") + (hours && minutes ? " " : "") + (minutes ? minutes + " minute" + (minutes === 1 ? "" : "s") : "") + " for each applicable section. Review the quiz and press Create quiz when you’re ready." });
        renderAiWidget(); return;
      }
      if (action === "change-time") { aiWidgetDurationChosen = false; renderAiWidget(); return; }
      renderAiWidget();
      return;
    }
    document.querySelectorAll('.cloud-more[open]').forEach((details) => {
      if (!details.contains(event.target)) details.removeAttribute('open');
    });
    const button = event.target.closest("[data-cloud]");
    if (button) handleAction(button);
  });
  document.addEventListener("keydown", (event) => {
    if (event.target.id === "aiWidgetPrompt" && event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      $("aiWidgetForm")?.requestSubmit();
    }
    if (event.key === "Escape" && aiWidgetOpen) { aiWidgetOpen = false; renderAiWidget(); }
  });
  document.addEventListener("submit", async (event) => {
    if (event.target.id === "cloudQuizForm") saveQuiz(event);
    if (event.target.id === "cloudAssistantForm") sendAssistantMessage(event);
  });
  document.addEventListener("input", (event) => {
    if (event.target.name === "cloudAnswer" && active && active.questions[current]?.type === "fillblank" && event.target.tagName === "INPUT") {
      answers[String(active.questions[current].number)] = event.target.value;
      saveLocalProgress();
    }
    if (event.target.id === "cloudJson" && pendingQuiz) {
      pendingQuiz = null;
      $("cloudTimerSetup")?.classList.add("hidden");
      const msg = $("cloudFormMessage");
      if (msg) { msg.classList.remove("error"); msg.textContent = "Questions changed. Validate them again before saving."; }
      if ($("cloudFile")) $("cloudFile").value = "";
    }
  });
  document.addEventListener("change", (event) => {
    if (event.target.id === "aiWidgetFile") { uploadAiWidgetQuestions(event).catch((error) => { aiWidgetMessages.push({ role: "assistant", content: error.message || "I could not read that file." }); renderAiWidget(); }); return; }
    if (event.target.id === "cloudFile" && pendingQuiz) {
      pendingQuiz = null;
      $("cloudTimerSetup")?.classList.add("hidden");
      const msg = $("cloudFormMessage");
      if (msg) { msg.classList.remove("error"); msg.textContent = "File changed. Validate the new file before saving."; }
    }
    if (event.target.id === "cloudCourseFilter") {
      courseFilter = event.target.value || "all";
      renderPanel();
    }
    if (event.target.name === "cloudAnswer" && active) {
      answers[String(active.questions[current].number)] = event.target.value;
      const question = event.target.closest(".cloud-question");
      if (question) {
        question.querySelectorAll(".cloud-option").forEach((option) => {
          const input = option.querySelector('input[name="cloudAnswer"]');
          option.classList.toggle("selected", !!input && input.checked);
        });
      }
      saveLocalProgress();
    }
  });
  const originalGo = window.go;
  if (typeof originalGo === "function") {
    window.go = (page) => {
      if (active) {
        clearInterval(timer); timer = null;
        saveProgress().then(() => {
          active = null;
          originalGo(page);
          if (page === "dashboard" && window.assessmentCloudRequest) load().catch((e) => showMessage(e.message,true));
        }).catch((error) => {
          deadline = Date.now() + remaining * 1000;
          startTimer();
          alert("The server did not confirm your progress. Stay on this quiz and try again. " + error.message);
        });
        return;
      }
      originalGo(page);
      if (page === "dashboard" && window.assessmentCloudRequest) load().catch((e) => showMessage(e.message,true));
    };
  }
  renderAiWidget();
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncAiWidgetViewport);
    window.visualViewport.addEventListener("scroll", syncAiWidgetViewport);
  }
  window.addEventListener("resize", syncAiWidgetViewport);
  window.addEventListener("assessment:authenticated", () => { refreshAiSessionStorageKey(); restoreAiWidgetSession(); renderAiWidget(); load().catch((e) => console.error(e)); });
  const refreshVisibleDashboard = () => {
    if (document.hidden || active || page !== "dashboard" || !window.assessmentCloudRequest || !$("cloudQuizPanel")) return;
    load().catch((error) => console.warn("Dashboard sync failed:", error));
  };
  window.addEventListener("focus", refreshVisibleDashboard);
  window.addEventListener("online", refreshVisibleDashboard);
  window.addEventListener("pageshow", refreshVisibleDashboard);
  setInterval(refreshVisibleDashboard, 20000);
  document.addEventListener("visibilitychange", () => {
    if (active && !checkpointPaused) {
      if (document.hidden) {
        tabPaused = true;
        clearInterval(timer); timer = null;
        saveLocalProgress();
      } else if (tabPaused) {
        tabPaused = false;
        deadline = Date.now() + remaining * 1000;
        startTimer();
      }
      return;
    }
    if (!document.hidden) refreshVisibleDashboard();
  });
  window.addEventListener("beforeunload", () => {
    if (active) {
      const left = checkpointPaused ? remaining : Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      const objLeft = section === "objective" ? left : remainingObjective;
      const theoryLeft = section === "theory" ? left : remainingTheory;
      const payload = {
        quizId:active.id, currentQuestion:current, currentSection:section, answers, baseRevision:Number(active.progress_revision || 0), remainingSeconds:left,
        remainingObjectiveSeconds:objLeft, remainingTheorySeconds:theoryLeft,
        startedAt:active.started_at || new Date().toISOString()
      };
      writeProgressDraft(payload, active.progress_revision);
      const token = (window.assessmentSessionGet ? window.assessmentSessionGet("as_access_token") : sessionStorage.getItem("as_access_token"));
      const key = "sb_publishable_PLTDroAZJ0umLWZLUyzXyA_pAiMUQPg";
      try { fetch("https://pmltlbgaazgfkhgxsaxu.supabase.co/functions/v1/quiz", {
        method:"POST", keepalive:true, cache:"no-store", headers:{"Content-Type":"application/json","apikey":key,"Authorization":"Bearer "+token},
        body:JSON.stringify({action:"save_progress",...payload})
      }); } catch (_e) {}
    }
  });
})();
