// Multi-Course Assessment Studio — static, local-first, NOT math-specific.
// Works for ANY course or program. Users upload their own course packs (JSON).
// Course name from the uploaded file is displayed everywhere on the site.

/* ---------------- storage ---------------- */
const AS_PACKS = "as_course_packs_v1",
  AS_ACTIVE = "as_active_course_v1",
  AS_THEME = "as_theme";

function readJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v == null ? fallback : v;
  } catch (e) {
    return fallback;
  }
}
function readState(key) {
  const v = readJSON(key, {});
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}
function normalizeState(v) {
  v = v && typeof v === "object" && !Array.isArray(v) ? v : {};
  v.attempts = Array.isArray(v.attempts) ? v.attempts : [];
  v.settings = v.settings && typeof v.settings === "object" ? v.settings : {};
  v.practiceMissed = Array.isArray(v.practiceMissed) ? v.practiceMissed : [];
  v.importedReports = Array.isArray(v.importedReports) ? v.importedReports : [];
  return v;
}
function freshState() {
  return normalizeState({ attempts: [], settings: {} });
}
const enc = (n) => encodeURIComponent(String(n || "").trim().toLowerCase());
const stateKeyFor = (name, courseId) => "as_state__" + enc(name) + "__" + courseId;
function loadProfileState(name, courseId) {
  return normalizeState(readState(stateKeyFor(name, courseId)));
}

/* ---------------- course packs ---------------- */
function normDiff(d) {
  const k = String(d || "").trim().toLowerCase();
  return {
    easy: "Easy",
    introductory: "Easy",
    medium: "Medium",
    intermediate: "Medium",
    hard: "Hard",
    advanced: "Hard",
  }[k] || "Medium";
}

const DEFAULT_COURSE = {
  schemaVersion: 1,
  course: {
    id: "gen101",
    code: "GEN 101",
    name: "Assessment Studio",
    title: "Generic Course",
    icon: "📚",
    description: "A generic assessment studio for any course or program.",
  },
  objective: [],
  theory: [],
};

let packs = readJSON(AS_PACKS, []);
if (!Array.isArray(packs)) packs = [];
packs = packs.filter((p) => p && p.course && p.course.id);

let pack = DEFAULT_COURSE,
  bank = [],
  theoryBank = [],
  topics = [];

function findPack(id) {
  if (id === DEFAULT_COURSE.course.id) return DEFAULT_COURSE;
  return packs.find((p) => p.course.id === id) || null;
}
function allPacks() {
  return [
    DEFAULT_COURSE,
    ...packs.filter((p) => p.course.id !== DEFAULT_COURSE.course.id),
  ];
}
function writePacks(list) {
  try {
    localStorage.setItem(AS_PACKS, JSON.stringify(list));
    return true;
  } catch (e) {
    alert(
      "Could not save the course pack: browser storage is full. Remove a stored course pack or clear old attempts, then try again."
    );
    return false;
  }
}

function applyPack(p) {
  pack = p && p.course ? p : DEFAULT_COURSE;
  bank = Array.isArray(pack.objective) ? pack.objective : [];
  theoryBank = Array.isArray(pack.theory) ? pack.theory : [];
  const derived = [];
  const declared = Array.isArray(pack.course.topics) ? pack.course.topics : [];
  // statedOrder
  for (let i = 0; i < declared.length; i++) {
    const t = declared[i];
    if (derived.includes(t)) derived.push(t); // actually we'll do it differently
  }
  // Rebuild derived from bank/theoryBank
  const derived2 = [];
  const allQs = bank.concat(theoryBank);
  for (let i = 0; i < allQs.length; i++) {
    const q = allQs[i];
    if (q.topic && !derived2.includes(q.topic)) derived2.push(q.topic);
  }
  // Add declared topics not already in derived2
  for (let i = 0; i < declared.length; i++) {
    const t = declared[i];
    if (!derived2.includes(t)) derived2.push(t);
  }
  topics = derived2;
}

/* ---------------- branding (displays course name everywhere) ---------------- */
function applyBranding() {
  const c = pack.course;
  document.title = c.name;
  const ms = document.querySelectorAll(".brand-mark");
  for (let i = 0; i < ms.length; i++) {
    ms[i].textContent = c.icon || "📚";
  }
  const b = document.querySelector(".brand b");
  if (b) b.textContent = c.code;
  const bs = document.querySelector(".brand small");
  if (bs) bs.textContent = c.title || "Assessment Studio";
  const top = document.querySelector(".top-title");
  if (top) top.textContent = c.name;
}

/* ---------------- identity + state ---------------- */
let user = localStorage.getItem("as_user") || "",
  page = "dashboard",
  state = freshState();

function save() {
  if (!user) return true;
  try {
    localStorage.setItem(stateKeyFor(user, pack.course.id), JSON.stringify(state));
    return true;
  } catch (e) {
    console.error(e);
    alert(
      "Save failed: browser storage may be full. Export a backup and remove old attempts, then try again."
    );
    return false;
  }
}

/* ---------------- helpers ---------------- */
function esc(s) {
  s = String(s == null ? "" : s);
  return s.replace(/[&<>\'"]/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  })[c]);
}
function header(t, s) {
  return '<div class="welcome"><h1>' + t + "</h1><p>" + s + "</p></div>";
}
function status(s) {
  return '<span class="status">' + esc(s) + "</span>";
}
function timeFmt(ms) {
  ms = Math.max(0, ms);
  return Math.floor(ms / 60000) + ":" + String(Math.floor(ms / 1000) % 60).padStart(2, "0");
}
function download(t, n, type) {
  type = type || "application/json";
  const blob = new Blob([t], { type }),
    u = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = u;
  a.download = n;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}

/* ---------------- practice ---------------- */
function practice() {
  let p = state.practice || {};
  if (p.items && p.items.length) {
    let q = p.items[p.index],
      opts = q.options || [],
      answered = p.answer !== undefined;
    let result = header("Practice", "Untimed learning mode · learn one question at a time");
    result += '<div class="practice-top">';
    result += '<span class="status">' + esc(q.topic || pack.course.code) + "</span>";
    result += '<span class="muted">Question ' + (p.index + 1) + " of " + p.items.length + "</span>";
    result += '<button onclick="practiceExit()">Change practice</button>';
    result += "</div>";
    result += '<div class="practice-progress"><span style="width:' + (((p.index + 1) / p.items.length) * 100) + '%"></span></div>';
    result += '<div class="card practice-question">';
    result += '<div class="muted small">' + esc(q.topic || "") + " · " + esc(q.difficulty || "") + "</div>";
    result += '<h2>' + esc(q.text || q.question || "Question") + "</h2>";
    result += '<div class="practice-options">';
    for (let i = 0; i < opts.length; i++) {
      const cls = (answered && i === q.answer ? "correct-option" : "") + (answered && p.answer === i && i !== q.answer ? "wrong-option" : "") + (answered ? "disabled" : "");
      result += '<button class="practice-option ' + cls + '" onclick="practiceAnswer(' + i + ')"><span>' + String.fromCharCode(65 + i) + "</span>" + esc(opts[i]) + "</button>";
    }
    result += "</div>";
    if (answered) {
      result += '<div class="practice-feedback ' + (p.answer === q.answer ? "feedback-correct" : "feedback-wrong") + '"><b>' + (p.answer === q.answer ? "Correct!" : "Not quite.") + "</b><p>Correct answer: " + esc(opts[q.answer] || q.answer_text || "See answer") + "</p><p>" + esc(q.explanation || "Review the correct answer, then try another question on this topic.") + "</p></div>";
      result += '<div class="actions"><button onclick="practiceNext()">' + (p.index === p.items.length - 1 ? "Finish practice" : "Next question") + "</button><button class='primary' onclick='practiceRetryMissed()'>Practise missed (" + (p.missed || []).length + ")</button></div>";
    } else {
      result += '<p class="muted small">Choose an answer to check it and see feedback.</p>';
    }
    result += "</div>";
    return result;
  }
  const missed = state.practiceMissed || [];
  if (!bank.length) {
    let r = header("Practice", "Build confidence at your own pace. No timer and no score pressure.");
    r += '<div class="card"><h2>No practice questions available</h2>';
    r += 'This course has no objective questions. Check the available written assessments or add another course pack.';
    r += '<div class="actions"><button class="primary" onclick="go(\'courses\')">Manage courses</button><button onclick="go(\'theory\')">Theory Test</button></div></div>';
    return r;
  }
  let r = header("Practice", "Build confidence at your own pace. No timer and no score pressure.");
  r += '<div class="grid two">';
  r += '<div class="card practice-start"><span class="status">Study mode</span><h2>Choose what to practise</h2><p>Pick a topic and difficulty. You\'ll get immediate feedback after each answer.</p>';
  r += '<div class="field"><label for="practiceTopic">Topic</label><select id="practiceTopic">';
  for (let i = 0; i < topics.length; i++) {
    r += '<option>' + esc(topics[i]) + "</option>";
  }
  r += "</select></div>";
  r += '<div class="field"><label for="practiceDifficulty">Difficulty</label><select id="practiceDifficulty"><option value="Mixed">Mixed</option><option>Easy</option><option>Medium</option><option>Hard</option></select></div>';
  r += '<div class="field"><label for="practiceCount">Questions</label><select id="practiceCount"><option>5</option><option selected>10</option><option>15</option><option>20</option></select></div>';
  r += '<button class="primary" onclick="practiceStart()">Start practice</button></div>';
  r += '<div class="card"><span class="status">Review</span><h2>Questions to revisit</h2><p>Keep working on questions you missed in your practice sessions.</p><div class="metric">' + missed.length + "</div>";
  if (missed.length) {
    r += '<button onclick="practiceReviewMissed()">Practise missed questions</button><p class="small muted">Missed questions are saved in this browser, for this course only.</p>';
  } else {
    r += '<p class="muted small">No missed questions yet. Your review list will appear here after practice.</p>';
  }
  r += "</div></div>";
  return r;
}
function practiceStart() {
  const t = document.querySelector("#practiceTopic").value,
    d = document.querySelector("#practiceDifficulty").value,
    n = Number(document.querySelector("#practiceCount").value);
  let items = bank.filter((q) => q.topic === t && (d === "Mixed" || q.difficulty === d));
  if (!items.length) {
    alert("No questions found for that selection. Try another difficulty.");
    return;
  }
  items = items.slice().sort(() => Math.random() - 0.5).slice(0, n);
  state.practice = { items: items, index: 0, missed: [] };
  delete state.practice.answer;
  save();
  render();
}
function practiceAnswer(i) {
  const p = state.practice;
  if (!p || p.answer !== undefined) return;
  const q = p.items[p.index];
  p.answer = i;

if (i !== q.answer) {
    p.missed = p.missed || [];
    if (p.missed.indexOf(q.id) === -1) p.missed.push(q.id);
    state.practiceMissed = state.practiceMissed || [];
    if (state.practiceMissed.indexOf(q.id) === -1) state.practiceMissed.push(q.id);
  }
  save();
  render();
}
function practiceNext() {
  const p = state.practice;
  if (!p) return;
  if (p.index < p.items.length - 1) {
    p.index++;
    delete p.answer;
    save();
    render();
  } else {
    state.practiceMissed = [...new Set([...(state.practiceMissed || []), ...(p.missed || [])])];
    state.practiceSummary = { total: p.items.length, missed: (p.missed || []).length };
    state.practice = null;
    save();
    render();
  }
}
function practiceRetryMissed() {
  const p = state.practice;
  if (!p) return;
  const ids = p.missed || [];
  const items = p.items.filter((q) => ids.indexOf(q.id) !== -1);
  if (!items.length) {
    alert("No missed questions in this set yet.");
    return;
  }
  state.practice = { items: items, index: 0, missed: [] };
  save();
  render();
}
function practiceReviewMissed() {
  const ids = state.practiceMissed || [];
  const items = bank.filter((q) => ids.indexOf(q.id) !== -1);
  if (!items.length) return;
  state.practice = { items: items, index: 0, missed: [] };
  save();
  render();
}
function practiceExit() {
  state.practice = null;
  save();
  render();
}

/* ---------------- dashboard ---------------- */
function dashboard() {
  const c = pack.course;
  const attempts = state.attempts.slice().reverse();
  const active = state.active;
  const answered = active
    ? active.answers.filter((answer) => answer !== undefined && answer !== null && String(answer).trim() !== "").length
    : 0;
  const activePercent = active && active.questions.length
    ? Math.round((answered / active.questions.length) * 100)
    : 0;

  const displayName = localStorage.getItem("as_user") || "Student";
  const username = localStorage.getItem("as_user_username");
  const welcomeText = (username ? "Username: @" + esc(username) + " · " : "") + esc(c.name) + " · Continue a test or review your previous results.";
  const initial = esc((displayName.trim().charAt(0) || "S").toUpperCase());
  let html = '<div class="dashboard-identity"><div class="user-avatar" aria-hidden="true">' + initial + '</div>' + header("Welcome, " + esc(displayName), welcomeText) + '</div>';
  html += '<div id="cloudQuizPanel"></div>';
  html += '<div class="section-title dashboard-section"><h2>Your assessments</h2><span class="muted small">' + attempts.length + ' completed</span></div>';

  if (active) {
    html += '<article class="assessment-card assessment-active">';
    html += '<div class="assessment-card-main"><div class="assessment-card-title"><h3>' + esc(active.type) + ' assessment</h3><span class="status pending">In progress</span></div>';
    html += '<p class="muted small">' + answered + ' of ' + active.questions.length + ' questions answered</p>';
    html += '<div class="assessment-progress"><span style="width:' + activePercent + '%"></span></div>';
    html += '<p class="assessment-progress-label">' + activePercent + '% completed</p></div>';
    html += '<button class="primary" onclick="go(\'' + active.type.toLowerCase() + '\')">Continue</button></article>';
  }

  if (attempts.length) {
    html += '<div class="assessment-list">';
    for (let i = 0; i < attempts.length; i++) {
      const a = attempts[i];
      const originalIndex = state.attempts.length - 1 - i;
      const isObjective = a.type === "Objective";
      const percent = isObjective && Number.isFinite(Number(a.percent)) ? Number(a.percent) : null;
      const date = a.date ? new Date(a.date).toLocaleDateString() : "Saved assessment";
      const score = isObjective ? (a.score || "Graded") : (a.provisionalMark == null ? "Awaiting marking" : String(a.provisionalMark));
      html += '<article class="assessment-card">';
      html += '<div class="assessment-card-main"><div class="assessment-card-title"><h3>' + esc(a.type) + ' assessment</h3><span class="status ' + (isObjective || a.status === "Published" ? 'completed' : 'pending') + '">' + esc(a.status || "Completed") + '</span></div>';
      html += '<p class="muted small">' + esc(date) + ' · ' + esc(c.code) + '</p>';
      if (isObjective) {
        html += '<div class="assessment-score">Score <strong>' + esc(score) + '</strong>' + (percent !== null ? '<span>' + percent + '%</span>' : '') + '</div>';
        html += '<div class="assessment-progress"><span style="width:100%"></span></div><p class="assessment-progress-label">100% completed</p>';
      } else {
        html += '<div class="assessment-score">' + esc(score) + '</div>';
        html += '<div class="assessment-progress"><span style="width:100%"></span></div><p class="assessment-progress-label">100% completed · written responses submitted</p>';
      }
      html += '</div><button onclick="review(' + originalIndex + ')">' + (isObjective ? 'View answers' : 'View submission') + '</button></article>';
    }
    html += '</div>';
  } else if (!active) {
    html += '<div class="empty-state"><div class="empty-icon">▤</div><h3>No assessments yet</h3><p>Start an objective or written assessment. Your progress and scores will appear here.</p></div>';
  }

  html += '<div class="section-title"><h2>Start a new assessment</h2></div>';
  html += '<div class="grid two">';
  if (bank.length) html += '<div class="card"><h3>Objective test</h3><p>' + bank.length + ' questions available · Automatically marked</p><button class="primary" onclick="go(\'assessments\')">Choose objective test</button></div>';
  if (theoryBank.length) html += '<div class="card"><h3>Written test</h3><p>' + theoryBank.length + ' questions available · AI-assisted marking</p><button class="primary" onclick="go(\'assessments\')">Choose written test</button></div>';
  if (!bank.length && !theoryBank.length) html += '<div class="card"><h3>Add a course pack</h3><p>Upload a question bank to begin practising.</p><button class="primary" onclick="go(\'courses\')">Manage courses</button></div>';
  html += '</div>';
  html += '<p class="dashboard-report-link"><button class="text-link" onclick="go(\'reports\')">Open reports and AI marking tools →</button></p>';
  return html;
}
function assessmentsPage() {
  const hasObjective = bank.length > 0;
  const hasTheory = theoryBank.length > 0;
  let html = header("Assessments", "Choose an assessment type available in the selected course.");
  html += '<div class="grid two assessment-choices">';
  if (hasObjective) html += '<section class="card"><span class="status">Automatically marked</span><h2>Objective assessment</h2><p>Answer multiple-choice questions and receive an automatically calculated result.</p><p class="muted">' + bank.length + ' questions available</p><button class="primary" onclick="go(\'objective\')">Configure objective test</button></section>';
  if (hasTheory) html += '<section class="card"><span class="status">Written responses</span><h2>Written assessment</h2><p>Write and submit responses to structured questions.</p><p class="muted">' + theoryBank.length + ' questions available</p><button class="primary" onclick="go(\'theory\')">Configure written test</button></section>';
  if (!hasObjective && !hasTheory) html += '<section class="card"><h2>No assessments available</h2><p>This course pack does not contain questions yet. Add a course pack with objective questions, written questions, or both.</p><button class="primary" onclick="go(\'courses\')">Add a course pack</button></section>';
  html += '</div>';
  return html;
}

/* ---------------- test setup ---------------- */
function testOverview(type, initial) {
  const topicEl = document.querySelector("#topics"),
    selected = topicEl
      ? Array.from(topicEl.selectedOptions).map((o) => o.value)
      : (initial && initial.topics) || [],
    difficulty = document.querySelector("#difficulty")?.value || (initial && initial.difficulty) || "Mixed",
    countInput = document.querySelector("#count"),
    count = Math.max(1, Number(countInput ? countInput.value : (initial && initial.count) || 10)),
    timeInput = document.querySelector("#time"),
    time = Math.max(1, Number(timeInput ? timeInput.value : (initial && initial.time) || Math.max(1, Math.ceil(count * 2)))),
    source = type === "Theory" ? theoryBank : bank,
    filtered = [],
    available = 0;
  for (let i = 0; i < source.length; i++) {
    const q = source[i];
    let topicMatch = false;
    if (!selected.length || selected.indexOf(q.topic) !== -1) topicMatch = true;
    let diffMatch = true;
    if (difficulty !== "Mixed") {
      const diffMap = { Introductory: "Easy", Intermediate: "Medium", Advanced: "Hard" };
      const qDiff = diffMap[q.difficulty] || q.difficulty;
      if (qDiff !== difficulty) diffMatch = false;
    }
    if (topicMatch && diffMatch) filtered.push(q);
  }
  available = filtered.length;
  let overviewHtml = '<div class="objective-overview-head">';
  overviewHtml += '<div>';
  overviewHtml += '<h2>Test Overview</h2>';
  overviewHtml += '<p class="overview-topics"><b>Topics:</b> ' + esc(selected.length ? selected.join(", ") : "All topics") + "</p>";
  overviewHtml += '<div class="overview-metrics">';
  overviewHtml += '<span><b>' + available + "</b><small>Questions available</small></span>";
  overviewHtml += '<span><b>' + count + "</b><small>Questions per test</small></span>";
  overviewHtml += '<span><b>' + time + "</b><small>Time limit</small></span>";
  overviewHtml += '<span><b>' + esc(difficulty) + "</b><small>Difficulty</small></span>";
  overviewHtml += "</div>";
  overviewHtml += "</div>";
  overviewHtml += '<button class="primary overview-start" ' + (available ? "" : "disabled") + ' onclick="startTest(\'' + type + '\')">Start ' + type + ' Test <span aria-hidden="true">→</span></button>';
  overviewHtml += "</div>";
  return overviewHtml;
}
function updateTestOverview(type) {
  const el = document.querySelector("#testOverview");
  if (el) el.innerHTML = testOverview(type, state.settings[type] || {});
}
function config(type) {
  let s = state.settings[type] || {},
    selected = (s.topics || []).filter((t) => topics.indexOf(t) !== -1),
    suggested = Math.max(1, Math.ceil((s.count || 10) * 2)),
    pane = (window.settingsPane && window.settingsPane[type]) || "topics",
    tabs = [ ["topics", "Topics"], ["difficulty", "Difficulty"], ["count", "Question count"], ["time", "Time"] ],
    tabbar = "",
    choices = "",
    source = type === "Theory" ? theoryBank : bank,
    sourceLen = source.length;
  for (let i = 0; i < tabs.length; i++) {
    if (tabbar) tabbar += "";
    tabbar += '<button ' + (pane === tabs[i][0] ? 'class="primary"' : "") + ' onclick="settingsTab(\'' + type + '\',\'' + tabs[i][1] + '\')">' + tabs[i][1] + "</button>";
  }
  if (pane === "topics") {
    choices = '<label for="topics">Choose one or more topics (Ctrl/⌘+click for multiple)</label><select id="topics" multiple size="' + Math.min(6, Math.max(2, topics.length)) + '">';
    for (let i = 0; i < topics.length; i++) {
      choices += '<option value="' + esc(topics[i]) + '" ' + (selected.indexOf(topics[i]) !== -1 ? "selected" : "") + ">" + esc(topics[i]) + "</option>";
    }
    choices += "<p class='muted'>Leave all unselected to include every topic.</p>";
    choices += "</select>";
  } else if (pane === "difficulty") {
    choices = '<select id="difficulty"><option ' + (!s.difficulty || s.difficulty === "Mixed" ? "selected" : "") + '>Mixed</option><option ' + (s.difficulty === "Easy" ? "selected" : "") + '>Easy</option><option value="Medium" ' + (s.difficulty === "Medium" ? "selected" : "") + '>Intermediate</option><option ' + (s.difficulty === "Hard" ? "selected" : "") + '>Hard</option></select>';
  } else if (pane === "count") {
    choices = '<input id="count" type="number" min="1" max="' + Math.max(1, sourceLen) + '" value="' + (s.count || 10) + '">';
  } else {
    choices = '<label>Minutes</label><input id="time" type="number" min="1" max="240" value="' + (s.time || suggested) + '"><p class="muted">Suggested: ' + suggested + ' minutes; you may edit this.</p>';
  }
  let html = header(type + " Assessment", "Review the overview, confirm settings and start.");
  html += '<div class="card"><h2>' + type + " Overview</h2>";
  html += '<p>' + (type === "Objective" ? "Multiple-choice assessment with automatic scoring." : "Written responses, workings and AI-assisted marking exchange.") + "</p>";
  html += '<p class="notice">Last performance: ' + esc(type === "Objective" ? state.objectiveLast || "No attempt yet" : state.theoryPublished || "No published result yet") + "</p>";
  if (sourceLen) {
    html += '<div class="card objective-overview-card" id="testOverview">' + testOverview(type, s) + "</div>";
  }
  html += '<div class="card"><h2>Settings Centre</h2>' + tabbar + '<div class="settings-pane"><h3>' + (tabs.find((x) => x[0] === pane) ? (tabs.find((x) => x[0] === pane)[1]) : "") + "</h3>" + choices + '<p class="muted">The overview updates as you change settings. Changes are confirmed when Start is pressed.</p></div></div>';
  if (!sourceLen) {
    html += '<div class="card"><h2>No ' + type.toLowerCase() + ' questions in this course</h2><p>This course pack does not include a ' + type.toLowerCase() + ' bank. Load another course pack from the Courses page.</p><div class="actions"><button class="primary" onclick="go(\'courses\')">Manage courses</button></div></div>';
  }
  return html;
}
function settingsTab(type, k) {
  const s = state.settings[type] || {};
  const topicsEl = document.querySelector("#topics");
  if (topicsEl) s.topics = Array.from(topicsEl.selectedOptions).map((o) => o.value);
  const diffEl = document.querySelector("#difficulty");
  if (diffEl) s.difficulty = diffEl.value;
  const countEl = document.querySelector("#count");
  if (countEl) s.count = Math.max(1, Number(countEl.value) || 1);
  const timeEl = document.querySelector("#time");
  if (timeEl) s.time = Math.max(1, Number(timeEl.value) || 1);
  state.settings[type] = s;
  window.settingsPane = window.settingsPane || {};
  window.settingsPane[type] = k;
  render();
}
function active(type) {
  const a = state.active;
  if (!a || a.type !== type) return config(type);
  if (a.type === "Objective") return objPage(a);
  return theoryPage(a);
}
function submitVisible(a) {
  return !!a && (a.index === a.questions.length - 1 || a.deadline - Date.now() <= 60000);
}
function objPage(a) {
  const q = a.questions[a.index];
  let html = header("Objective Test", "Question " + (a.index + 1) + " of " + a.questions.length);
  html += '<div class="row card"><b>' + (a.index + 1) + "/" + a.questions.length + "</b><b id=\"timer\">" + timeFmt(a.deadline - Date.now()) + "</b></div>";
  html += '<div class="question-layout">';
  html += '<div class="card"><h3>Navigator</h3><div class="navigator">';
  for (let i = 0; i < a.questions.length; i++) {
    html += '<button class="' + (i === a.index ? "nav-current" : "") + '" onclick="jump(' + i + '">' + (i + 1) + (a.answers[i] != null ? " ✓" : "") + "</button>";
  }
  html += "</div></div>";
  html += '<div class="card">';
  html += '<p class="muted">' + esc(q.topic) + " · " + esc(q.difficulty) + "</p>";
  html += '<h2>' + esc(q.text) + "</h2>";
  for (let i = 0; i < q.options.length; i++) {
    html += '<label class="listrow"><span><input type="radio" name="answer" value="' + i + '" ' + (a.answers[a.index] === i ? "checked" : "") + '> ' + esc(q.options[i]) + "</span></label>";
  }
  html += '<div class="actions objective-controls"><button onclick="prevQ()">← Previous</button><button onclick="nextQ()">Next →</button></div>';
  html += '<div class="submit-center ' + (submitVisible(a) ? "" : "hidden") + '"><button class="primary submit-test" onclick="submitAttempt()">Submit Test</button></div>';
  html += "</div>";
  html += "</div>";
  return html;
}
function theoryPage(a) {
  const q = a.questions[a.index];
  let html = header("Theory Test", "Question " + (a.index + 1) + " of " + a.questions.length);
  html += '<div class="row card"><b>' + (a.index + 1) + "/" + a.questions.length + "</b><b id=\"timer\">" + timeFmt(a.deadline - Date.now()) + "</b></div>";
  html += '<div class="question-layout">';
  html += '<div class="card"><h3>Navigator</h3><div class="navigator">';
  for (let i = 0; i < a.questions.length; i++) {
    html += '<button class="' + (i === a.index ? "nav-current" : "") + '" onclick="jump(' + i + '">' + (i + 1) + (String(a.answers[i] || "").trim() ? " ✓" : "") + "</button>";
  }
  html += "</div></div>";
  html += '<div class="card">';
  html += '<p class="muted">' + esc(q.topic) + " · " + esc(q.difficulty) + "</p>";
  html += '<h2>' + esc(q.text || q.prompt) + "</h2>";
  if (q.parts && q.parts.length) {
    html += '<div class="theory-subparts"><h3>Sub-questions</h3><ol>';
    for (let i = 0; i < q.parts.length; i++) {
      html += '<li>' + esc(q.parts[i]) + "</li>";
    }
    html += "</ol><p class='muted'>Indicative total: " + esc(q.marks || 0) + " marks</p></div>";
  }
  html += '<div class="field"><label for="response">Working and answer</label><textarea id="response" placeholder="Write your working...">' + esc(a.answers[a.index] || "") + "</textarea></div>";
  html += '<div class="actions"><button onclick="prevQ()">← Previous</button><button onclick="nextQ()">Next →</button></div>';
  html += '<div class="submit-center ' + (submitVisible(a) ? "" : "hidden") + '"><button class="primary submit-test" onclick="submitAttempt()">Submit Test</button></div>';
  html += "</div>";
  return html;
}
function startTest(type) {
  const saved = state.settings[type] || {};
  const topicControl = document.querySelector("#topics"),
    difficultyControl = document.querySelector("#difficulty"),
    countControl = document.querySelector("#count"),
    timeControl = document.querySelector("#time");
  const selected = topicControl
    ? Array.from(topicControl.selectedOptions).map((o) => o.value)
    : (saved && saved.topics) || [];
  const diff = difficultyControl ? difficultyControl.value : (saved && saved.difficulty) || "Mixed";
  const countRequested = Math.max(1, Number(countControl ? countControl.value : (saved && saved.count) || 10));
  const mins = Math.max(
    1,
    Math.min(
      240,
      Number(timeControl ? timeControl.value : (saved && saved.time) || Math.max(1, Math.ceil(countRequested * 2)))
    )
  );
  let sourceBank = [];
  if (type === "Theory") {
    for (let i = 0; i < theoryBank.length; i++) {
      const q = theoryBank[i];
      sourceBank.push({
        id: q.id,
        topic: q.topic,
        difficulty: { Introductory: "Easy", Intermediate: "Medium", Advanced: "Hard" }[q.difficulty] || q.difficulty,
        text: q.prompt,
        options: [],
        answer: null,
        source: q.source_note,
        parts: q.parts,
        marks: q.marks,
        marking_guidance: q.marking_guidance,
      });
    }
  } else {
    sourceBank = bank;
  }
  let eligible = [];
  for (let i = 0; i < sourceBank.length; i++) {
    const q = sourceBank[i];
    let topicMatch = false;
    if (!selected.length || selected.indexOf(q.topic) !== -1) topicMatch = true;
    if (q.text) eligible.push(q);
  }
  let pool = [];
  if (diff === "Mixed") {
    for (let i = 0; i < eligible.length; i++) {
      const q = eligible[i];
      if (["Easy", "Medium", "Intermediate", "Hard"].indexOf(q.difficulty) !== -1) pool.push(q);
    }
  } else {
    for (let i = 0; i < eligible.length; i++) {
      const q = eligible[i];
      if (q.difficulty === diff || (diff === "Medium" && q.difficulty === "Intermediate")) pool.push(q);
    }
  }
  if (!pool.length) {
    alert("No questions match those settings. Choose different topics or difficulty.");
    return;
  }
  const count = Math.min(pool.length, countRequested);
  state.settings[type] = { topics: selected, difficulty: diff, count: count, time: mins };
  const shuffled = (arr) => arr.slice().sort(() => Math.random() - 0.5);
  let chosen = [];
  let used = new Set();
  if (type === "Objective" && diff === "Mixed" && count > 0) {
    const raw = [count * 0.25, count * 0.15, count * 0.3, count * 0.3];
    let quota = raw.map((v) => Math.floor(v));
    let left = count - quota.reduce((a, b) => a + b, 0);
    const fracRows = [];
    for (let i = 0; i < raw.length; i++) {
      fracRows.push({ i: i, frac: raw[i] - Math.floor(raw[i]) });
    }
    fracRows.sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < left; i++) {
      quota[fracRows[i].i]++;
    }
    const take = (arr, n) => {
      for (let j = 0; j < arr.length && chosen.length < count && n > 0; j++) {
        const q = arr[j];
        if (!used.has(q.id)) {
          chosen.push(q);
          used.add(q.id);
          n--;
        }
      }
    };
    take(pool, quota[0]);
    take(pool.filter((q) => q.difficulty === "Easy"), quota[1]);
    take(pool.filter((q) => q.difficulty === "Medium" || q.difficulty === "Intermediate"), quota[2]);
    take(pool.filter((q) => q.difficulty === "Hard"), quota[3]);
    take(pool.filter((q) => !used.has(q.id)), count - chosen.length);
    pool = chosen;
  } else {
    pool = shuffled(pool).slice(0, count);
  }
  // Remove duplicates by ID
  const unique = new Map();
  for (let i = 0; i < pool.length; i++) {
    const q = pool[i];
    if (!unique.has(q.id)) unique.set(q.id, q);
  }
  pool = [...unique.values()].slice(0, count);
  const questions = [];
  for (let i = 0; i < pool.length; i++) {
    const q = pool[i];
    questions.push({
      id: q.id,
      topic: q.topic,
      difficulty: q.difficulty,
      text: q.text,
      options: q.options,
      answer: q.answer,
      source: q.source,
      parts: q.parts,
      marks: q.marks,
      marking_guidance: q.marking_guidance,
      explanation: q.explanation,
    });
  }
  const startedAt = Date.now();
  state.active = {
    type: type,
    questions: questions,
    index: 0,
    answers: [],
    startedAt: startedAt,
    deadline: startedAt + mins * 60000,
  };
  save();
  go(type.toLowerCase());
}

/* ---------------- during a test ---------------- */
function capture() {
  const a = state.active;
  if (!a) return;
  if (a.type === "Objective") {
    const r = document.querySelector("input[name=answer]:checked");
    if (r) a.answers[a.index] = +r.value;
  } else {
    const r = document.querySelector("#response");
    if (r) a.answers[a.index] = r.value;
  }
}
function jump(i) {
  capture();
  state.active.index = Math.max(0, Math.min(state.active.questions.length - 1, i));
  save();
  render();
}
function prevQ() {
  jump(state.active.index - 1);
}
function nextQ() {
  jump(state.active.index + 1);
}
function submitAttempt(auto) {
  capture();
  if (!state.active) return;
  if (!auto && !confirm("Submit and save this attempt?")) return;

const a = state.active,
    record = {
      id: "SUB-" + Date.now(),
      type: a.type,
      course: pack.course.id,
      date: new Date().toISOString(),
      questions: a.questions,
      answers: a.answers,
      status: a.type === "Theory" ? "Awaiting AI Marking" : "Submitted",
      durationMs: Math.max(0, Date.now() - (a.startedAt || a.deadline)),
    };
  if (a.type === "Objective") {
    let score = 0;
    for (let i = 0; i < a.questions.length; i++) {
      if (a.answers[i] === a.questions[i].answer) score++;
    }
    record.score = score + "/" + a.questions.length;
    record.percent = a.questions.length ? Math.round((score / a.questions.length) * 100) : 0;
    record.review = [];
    for (let i = 0; i < a.questions.length; i++) {
      const q = a.questions[i];
      record.review.push({
        question: q.text,
        topic: q.topic,
        options: q.options,
        correct: q.options ? q.options[q.answer] : null,
        selected: q.options ? q.options[a.answers[i]] : null,
        isCorrect: a.answers[i] === q.answer,
        explanation: q.explanation || "",
      });
    }
    state.objectiveLast = record.score;
    state.solutionsUnlocked = true;
  } else {
    record.score = "Awaiting AI Marking";
  }
  state.attempts.push(record);
  state.active = null;
  save();
  if (auto) alert("Time expired. Your saved responses have been submitted.");
  go("dashboard");
}

/* ---------------- reports ---------------- */
function reports() {
  const pane = window.reportPane || "overview";
  const tabs = [ ["overview", "Overview"], ["objective", "Objective"], ["theory", "Theory"], ["exchange", "Report Exchange"] ];
  let tabbar = "";
  for (let i = 0; i < tabs.length; i++) {
    tabbar += '<button ' + (pane === tabs[i][0] ? 'class="primary"' : "") + ' onclick="reportTab(\'' + tabs[i][1] + '\')">' + tabs[i][1] + "</button>";
  }
  let body = "";
  if (pane === "overview") {
    body += '<div class="grid four">';
    body += '<div class="card"><p>Objective latest</p><div class="metric">' + esc(state.objectiveLast || "—") + "</div></div>";
    body += '<div class="card"><p>Theory latest</p><div class="metric">' + esc(state.theoryPublished || "—") + "</div></div>";
    body += '<div class="card"><p>Attempts</p><div class="metric">' + state.attempts.length + "</div></div>";
    body += '<div class="card"><p>Imported reports</p><div class="metric">' + (state.importedReports ? state.importedReports.length : 0) + "</div></div>";
    body += "</div>";
    body += '<div class="card"><h3>Recent attempts</h3>';
    if (state.attempts.length) {
      body += state.attempts.slice().reverse().slice(0, 8).map((a, i) => '<div class="listrow"><div><b>' + esc(a.type) + " · " + esc(a.score || a.status || "Submitted") + "</b><p>" + esc(a.date || "") + "</p></div><button onclick=\"review(" + (state.attempts.length - 1 - i) + ")\">Review</button></div>").join("");
    } else {
      body += "No attempts recorded.";
    }
    body += "</div>";
  } else if (pane === "objective") {
    const arr = state.attempts.filter((a) => a.type === "Objective");
    body += '<div class="card"><h3>Objective test reports</h3><p class="muted">Open a detailed report to view your score, topic performance and answer-by-answer feedback.</p>';
    if (arr.length) {
      body += arr.slice().reverse().map((a) => '<div class="listrow"><div><b>' + esc(a.score || a.status) + "</b><p>" + esc(a.date || "") + "</p></div><button class='primary' onclick='objectiveDetailedReport(\'" + a.id + "\')'>View detailed report of objective test</button></div>").join("");
    } else {
      body += "No objective attempts yet.";
    }
    body += "</div>";
  } else if (pane === "theory") {
    const arr = state.attempts.filter((a) => a.type === "Theory");
    body += '<div class="card"><h3>Theory submissions and marks</h3>';
    if (arr.length) {
      body += arr.slice().reverse().map((a) => '<div class="listrow"><div><b>' + esc(a.status || "Submitted") + " · " + esc(a.provisionalMark == null ? "Awaiting marking" : a.provisionalMark) + "</b><p>" + esc(a.date || "") + " · " + esc(a.id) + "</p></div><button class='primary' onclick='theoryDetailedReport(\'" + a.id + "\')'>View detailed report of theory test</button></div>").join("");
    } else {
      body += "No theory submissions yet.";
    }
    body += "</div>";
  } else {
    body += '<div class="grid two">';
    body += '<div class="card"><h3>Export for AI</h3><p>Exports the actual questions, responses, submission ID and assessment context.</p>';
    body += '<label for="aiAttempt">Choose assessment to export</label><select id="aiAttempt">';
    if (state.attempts) {
      state.attempts.slice().reverse().map((a) => {
        body += '<option value="' + esc(a.id) + '">' + esc(a.type) + " · " + esc(a.date || "") + " · " + esc(a.score || a.status || "Submitted") + "</option>";
      });
    }
    body += "</select><button class='primary' onclick='exportAI($('#aiAttempt').value)'>Export selected assessment</button>";
    body += "</div>";
    body += '<div class="card"><h3>Import AI report</h3><input id="aiFile" type="file" accept="application/json,.json"><p><button class="primary" onclick="importAI()">Validate and import</button></p>';
    body += "</div>";
    body += '<div class="card"><h3>Report exchange status</h3>';
    if (state.importedReports && state.importedReports.length) {
      state.importedReports.slice().reverse().map((r) => {
        body += '<div class="listrow"><div><b>' + esc(r.status) + "</b><p>" + esc(r.submissionId) + " · " + esc(r.date) + "</p></div><button onclick='approveReport(\'" + esc(r.submissionId) + "\')'>Publish</button></div>";
      });
    } else {
      body += "No imported reports yet. Imported reports are provisional until approved.";
    }
    body += "</div>";
    body += "</div>";
  }
  let html = header("Reports", "Your assessment records and AI report exchange.");
  html += '<div class="card"><h2>Reports</h2>' + tabbar + "</div>";
  html += body;
  return html;
}
function objectiveDetailedReport(id) {
  const a = state.attempts.find((x) => x.id === id && x.type === "Objective");
  if (!a) return;
  const qs = a.review || [],
    total = qs.length,
    correct = (() => { let c = 0; for (let i = 0; i < qs.length; i++) if (qs[i].isCorrect) c++; return c; })(),
    wrong = total - correct;
  const topicStats = {};
  for (let i = 0; i < qs.length; i++) {
    const k = qs[i].topic || "General";
    if (!topicStats[k]) topicStats[k] = { total: 0, correct: 0 };
    topicStats[k].total++;
    if (qs[i].isCorrect) topicStats[k].correct++;
  }
  let html = header("Detailed Objective Test Report", esc(a.date || "Objective assessment"));
  html += '<div class="card"><button onclick="reportTab(\'objective\')">Back to Objective Reports</button><button class="primary" onclick="go(\'solutions\')">Open Solution and Explanation Centre</button>';
  html += '<div class="grid four" style="margin-top:16px">';
  html += '<div class="card"><p>Score</p><div class="metric">' + esc(a.score || correct + "/" + total) + "</div></div>";
  html += '<div class="card"><p>Percentage</p><div class="metric">' + (Number(a.percent ?? (total ? Math.round((correct / total) * 100) : 0)) + "%") + "</div></div>";
  html += '<div class="card"><p>Correct</p><div class="metric">' + correct + "</div></div>";
  html += '<div class="card"><p>Incorrect / unanswered</p><div class="metric">' + wrong + "</div></div>";
  html += "</div>";
  html += '<h3>Topic performance</h3>';
  if (Object.keys(topicStats).length) {
    html += Object.entries(topicStats).map(([name, v]) => '<div class="listrow"><div><b>' + esc(name) + "</b><p>" + v.correct + " of " + v.total + " correct · " + Math.round((v.correct / v.total) * 100) + "%</p></div>").join("");
  } else {
    html += "No topic data available.";
  }
  html += '<h3>Answer review</h3>';
  if (qs.length) {
    html += qs.map((q, i) => '<div class="card" style="margin-top:12px"><b>' + (i + 1) + ". " + esc(q.question) + "</b><p class='muted'>Topic: " + esc(q.topic || "General") + "</p><p>Your answer: " + esc(q.selected || "Unanswered") + "</p><p>Correct answer: " + esc(q.correct || "Unavailable") + "</p><p><b>" + (q.isCorrect ? "Correct" : "Incorrect") + "</b></p><p>" + esc(q.explanation || "No explanation available for this item.") + "</p></div>").join("");
  } else {
    html += "No answer review available.";
  }
  return html;
}
function theoryDetailedReport(id) {
  const a = state.attempts.find((x) => x.id === id && x.type === "Theory");
  if (!a) return;
  const qs = a.questions || [],
    answers = a.answers || [],
    maxMarks = (() => { let m = 0; for (let i = 0; i < qs.length; i++) { m += Number(qs[i].marks || 0); } return m; })(),
    mark = a.provisionalMark;
  let html = header("Detailed Theory Test Report", esc(a.date || "Theory assessment"));
  html += '<div class="card"><button onclick="reportTab(\'theory\')">Back to Theory Reports</button><button class="primary" onclick="go(\'solutions\')">Open Solution and Explanation Centre</button>';
  html += '<div class="grid three" style="margin-top:16px">';
  html += '<div class="card"><p>Mark</p><div class="metric">' + (mark == null ? "Awaiting marking" : esc(mark) + (maxMarks ? " / " + maxMarks : "")) + "</div></div>";
  html += '<div class="card"><p>Status</p><div class="metric">' + esc(a.status || "Submitted") + "</div></div>";
  html += '<div class="card"><p>Questions</p><div class="metric">' + qs.length + "</div></div>";
  html += "</div>";
  if (a.feedback) {
    html += '<h3>Marker feedback</h3><p>' + esc(a.feedback) + "</p>";
  }
  html += '<h3>Submitted answers</h3>';
  if (qs.length) {
    html += qs.map((q, i) => '<div class="card" style="margin-top:12px"><b>' + (i + 1) + ". " + esc(q.text || q.prompt || "Question") + "</b><p class='muted'>" + esc(q.topic || "") + (q.marks ? " · " + esc(q.marks) + " marks" : "") + "</p><p><b>Your response</b></p>" + esc(answers[i] || "No response submitted") + "</div>").join("");
  } else {
    html += "No submitted answers are available.";
  }
  return html;
}
function reportTab(k) {
  window.reportPane = k;
  render();
}
function approveReport(id) {
  const a = state.attempts.find((x) => x.id === id);
  const r = (state.importedReports || []).find((x) => x.submissionId === id);
  if (!a || !r) return;
  if (!confirm("Publish this imported report?")) return;
  a.status = "Published";
  a.publishedMark = a.provisionalMark;
  state.theoryPublished = a.publishedMark;
  save();
  render();
}
function review(i) {
  const a = state.attempts[i];
  if (!a) return;
  const qs = a.type === "Objective" ? a.review || [] : a.questions || [];
  let body = '<div class="review-layout">';
  body += '<aside class="card review-nav"><button onclick="go(\'reports\')">Back to reports</button><h3>Question navigator</h3><div class="navigator">';
  for (let j = 0; j < qs.length; j++) {
    body += '<button onclick="document.getElementById(\'review-q-' + j + "\').scrollIntoView({behavior:\'smooth\',block:\'start\'})'>" + (j + 1) + "</button>";
  }
  body += "</div></aside>";
  body += '<div class="review-questions">';
  if (a.type === "Objective") {
    body += qs.map((q, j) => '<div id="review-q-' + j + '" class="card review-question"><b>' + (j + 1) + ". " + esc(q.question) + "</b><p>Selected: " + esc(q.selected || "Unanswered") + "</p><p>Correct: " + esc(q.correct) + "</p><p>" + (q.isCorrect ? "Correct" : "Incorrect") + "</p><p>" + esc(q.explanation || "No explanation available for this item.") + "</p></div>").join("");
  } else {
    body += qs.map((q, j) => '<div id="review-q-' + j + '" class="card review-question"><b>' + (j + 1) + ". " + esc(q.text || q.prompt || "Question") + "</b><p>" + esc(a.answers ? a.answers[j] || "Unanswered" : "Unanswered") + "</p></div>").join("");
  }
  body += "</div></div>";
  content.innerHTML = header("Attempt Review", a.type + " · " + esc(a.score || a.status)) + body;
}
function exportAI(id) {
  const a = id
    ? state.attempts.find((x) => x.id === id)
    : state.attempts.slice().reverse().find((x) => x.type === "Theory") || state.attempts.slice().reverse().find((x) => x.type === "Objective");
  if (!a) {
    alert("Submit an assessment first.");
    return;
  }
  const pkg = {
    schemaVersion: 2,
    course: pack.course.code,
    courseId: pack.course.id,
    submissionId: a.id,
    type: a.type,
    exportedAt: new Date().toISOString(),
    attempt: a,
    instructions: "Mark only the provided Theory responses using a supplied rubric if available. Give partial credit with justification; flag ambiguity. Do not invent missing workings, questions or criteria. Return JSON including submissionId, question marks, total, feedback and flags. Objective records should be analyzed, not remarked.",
  };
  download(JSON.stringify(pkg, null, 2), pack.course.id + "-AI-Export.json");
}
function importAI() {
  const f = document.querySelector("#aiFile").files[0];
  if (!f) return alert("Choose a JSON report.");
  const r = new FileReader();
  r.onload = () => {
    try {
      const d = JSON.parse(r.result.replace(/^\uFEFF/, ""));
      if (!d.submissionId) throw Error("Missing submission ID");
      const a = state.attempts.find((x) => x.id === d.submissionId);
      if (!a) throw Error("Submission ID does not match a saved attempt");
      if (a.type !== "Theory") throw Error("AI marks can only be imported for Theory submissions");
      if (d.total == null || !Number.isFinite(Number(d.total)) || Number(d.total) < 0) throw Error("Missing or invalid total mark");
      const maxMarks = (a.questions || []).reduce((n, q) => n + (Number(q.marks) || 0), 0);
      if (maxMarks > 0 && Number(d.total) > maxMarks) throw Error("Imported mark exceeds the available marks (" + maxMarks + ")");
      if (!confirm("Import this report as provisional for review?")) return;
      state.importedReports = state.importedReports || [];
      state.importedReports.push({ date: new Date().toISOString(), submissionId: d.submissionId, data: d, status: "Awaiting Approval" });
      a.provisionalMark = Number(d.total);
      a.feedback = d.feedback;
      a.status = "Awaiting Approval";
      save();
      alert("Report validated against the submission ID and saved as provisional.");
      render();
    } catch (e) {
      alert("Import rejected: " + e.message);
    }
  };
  r.readAsText(f);
}
function solutions() {
  const obj = state.attempts.filter((a) => a.type === "Objective").slice().reverse(),
    th = state.attempts.filter((a) => a.type === "Theory").slice().reverse();
  const type = window.solutionType || "Objective",
    list = type === "Objective" ? obj : th,
    selectedId = window.solutionAttemptId || list[0]?.id,
    attempt = list.find((a) => a.id === selectedId) || list[0];
  let tabs = "";
  if (type === "Objective") tabs += '<button class="primary" onclick="solutionTypeSet(\'Objective\')">Objective Solutions</button>';
  else tabs += '<button onclick="solutionTypeSet(\'Objective\')">Objective Solutions</button>';
  if (type === "Theory") tabs += '<button class="primary" onclick="solutionTypeSet(\'Theory\')">Theory Solutions</button>';
  else tabs += '<button onclick="solutionTypeSet(\'Theory\')">Theory Solutions</button>';
  let selector = "";
  if (list.length) {
    selector += '<div class="field"><label for="solutionAttempt">Select a test attempt to view its solutions</label><select id="solutionAttempt" onchange="solutionAttemptSet(this.value)">';
    for (let i = 0; i < list.length; i++) {
      selector += '<option value="' + esc(list[i].id) + '" ' + (list[i].id === (attempt ? attempt.id : "") ? "selected" : "") + '>' + esc(list[i].date) + " · " + esc(list[i].score || list[i].status || "Submitted") + "</option>";
    }
    selector += "</select></div>";
  } else {
    selector += "<p>No tests submitted in this section yet.</p>";
  }
  let body = "";
  if (attempt && type === "Objective") {
    body += '<h3>' + esc(attempt.date) + " · " + esc(attempt.score || "") + "</h3>";
    body += '<div class="solution-nav">';
    if (attempt.review) {
      body += attempt.review.map((q, i) => "<button onclick=\"document.getElementById('sol-o-" + esc(attempt.id) + "-" + i + "').scrollIntoView({behavior:'smooth',block:'start'})\">" + (i + 1) + "</button>").join("");
    }
    body += "</div>";
    if (attempt.review) {
      body += attempt.review.map((q, i) => '<div id="sol-o-' + esc(attempt.id) + "-" + i + '" class="card solution-question" style="margin:10px 0"><b>' + (i + 1) + ". " + esc(q.question) + '</b><p>Correct answer: ' + esc(q.correct) + "</p><p>Your answer: " + esc(q.selected || "Unanswered") + "</p><p>" + esc(q.explanation || "") + "</p></div>").join("");
    }
  } else if (attempt) {
    body += '<h3>' + esc(attempt.date) + " · " + esc(attempt.provisionalMark == null ? attempt.status || "Awaiting marking" : attempt.provisionalMark) + "</h3>";
    body += '<div class="solution-nav">';
    if (attempt.questions) {
      body += attempt.questions.map((q, i) => "<button onclick=\"document.getElementById('sol-t-" + esc(attempt.id) + "-" + i + "').scrollIntoView({behavior:'smooth',block:'start'})\">" + (i + 1) + "</button>").join("");
    }
    body += "</div>";
    if (attempt.questions) {
      body += attempt.questions.map((q, i) => '<div id="sol-t-' + esc(attempt.id) + "-" + i + '" class="card solution-question" style="margin:10px 0"><b>' + (i + 1) + ". " + esc(q.text || q.prompt || "Question") + '</b><p>Your response: ' + esc(attempt.answers ? attempt.answers[i] || "No response submitted" : "No response submitted") + "</p>" + (attempt.feedback ? '<p>Feedback: ' + esc(attempt.feedback) + "</p>" : "") + (q.marking_guidance ? '<p class="muted">Marking guidance: ' + esc(q.marking_guidance) + "</p>" : "") + "</div>").join("");
    }
  }
  let html = header("Solutions & Explanations", "Choose a test first, then navigate its questions.");
  html += '<div class="card">' + tabs + selector + body + "</div>";
  return html;
}
function solutionTypeSet(type) {
  window.solutionType = type;
  window.solutionAttemptId = null;
  render();
}
function solutionAttemptSet(id) {
  window.solutionAttemptId = id;
  render();
}

/* ---------------- courses ---------------- */
function coursesPage() {
  const c = pack.course;
  let list = "";
  const all = allPacks();
  for (let i = 0; i < all.length; i++) {
    const p = all[i];
    const active = p.course.id === c.id;
    const builtin = p.course.id === DEFAULT_COURSE.course.id;
    let item = '<div class="listrow">';
    item += '<div><b>' + esc(p.course.name) + "</b>";
    if (active) item += ' <span class="status">Active</span>';
    if (builtin) item += ' <span class="status">Built-in</span>';
    item += "</b>";
    item += '<p>' + esc(p.course.code) + " · " + (p.objective ? p.objective.length : 0) + " objective · " + (p.theory ? p.theory.length : 0) + " theory</p>";
    item += '<div class="actions course-actions">';
    if (!active) item += '<button class="primary" onclick="switchCourse(\'' + p.course.id + '\')">Use</button>';
    item += '<button onclick="exportPack(\'' + p.course.id + '\')">Export</button>';
    if (!builtin) item += '<button onclick="deletePack(\'' + p.course.id + '\')">Delete</button>';
    item += "</div>";
    item += "</div>";
    list += item;
  }
  let html = header("Courses", "Load, switch and manage course question banks.");
  html += '<div class="card">';
  html += '<div class="row" style="justify-content:flex-start">';
  html += '<div class="brand-mark">' + esc(c.icon || "📚") + "</div>";
  html += '<div><h2 style="margin:0">' + esc(c.name) + "</h2>";
  html += '<p class="muted">' + esc(c.code) + (c.title ? " · " + esc(c.title) : "") + "</p>";
  html += "</div>";
  html += "</div>";
  html += '<div class="grid four" style="margin-top:16px">';
  html += '<div class="card"><p>Objective questions</p><div class="metric">' + bank.length + "</div></div>";
  html += '<div class="card"><p>Theory questions</p><div class="metric">' + theoryBank.length + "</div></div>";
  html += '<div class="card"><p>Topics</p><div class="metric">' + topics.length + "</div></div>";
  html += '<div class="card"><p>Attempts saved</p><div class="metric">' + state.attempts.length + "</div></div>";
  html += "</div>";
  html += '<div class="course-data-actions"><h3>Progress backup</h3><p class="muted">Progress is stored in this browser on this device. Export a backup before changing devices or clearing browser data.</p>';
  html += '<div class="actions"><button class="primary" onclick="exportBackup()">Export progress backup</button><button onclick="document.getElementById(\'backupFile\').click()">Restore progress backup</button><button onclick="resetProgress()">Reset course progress</button></div>';
  html += '<input id="backupFile" class="visually-hidden-file" type="file" accept="application/json,.json"></div>';
  html += "</div>";
  html += '<div class="card" id="courseDrop">';
  html += '<h2>Add a course pack</h2>';
  html += '<p>Upload a JSON file. The <b>course name inside the file</b> becomes the name shown across the whole site. The pack can replace the question bank without changing any code.</p>';
  html += '<input id="coursePackFile" type="file" accept="application/json,.json">';
  html += '<p class="muted small">You can also drag a JSON file onto this card. Accepted keys: <code>course</code> (with <code>name</code>, optional <code>code</code>, <code>title</code>, <code>icon</code>, <code>description</code>, <code>topics</code>), <code>objective</code> and <code>theory</code> arrays.</p>';
  html += '<details><summary>Minimal pack format</summary>';
  html += '<pre class="pack-sample">';
  html += '{\n  "course": {\n    "id": "mycourse",\n    "name": "My Course",\n    "code": "MY 101",\n    "title": "Course Title",\n    "icon": "📚"\n  },\n  "objective": [\n    {\n      "id": "GEN-O1",\n      "topic": "General",\n      "difficulty": "Easy",\n      "text": "Question text",\n      "options": ["A", "B", "C", "D"]\n      "answer": 1,\n      "explanation": "Why this is the answer."\n    }\n  ],\n  "theory": [\n    {\n      "id": "GEN-T1",\n      "topic": "General",\n      "difficulty": "Intermediate",\n      "prompt": "Written question",\n      "parts": ["Part a", "Part b"]\n      "marks": 5,\n      "marking_guidance": "Award marks for ..."\n    }\n  ]\n}';
  html += "</pre>";
  html += "</details>";
  html += "</div>";
  html += '<div class="card"><h2>Course library</h2><p class="muted">Stored in this browser. The built-in course is always available.</p>' + list + "</div>";
  return html;
}
function switchCourse(id) {
  const next = findPack(id);
  if (!next) {
    alert("That course pack is not available.");
    return;
  }
  if (user) save();
  localStorage.setItem(AS_ACTIVE, next.course.id);
  applyPack(next);
  if (user) {
    state = loadProfileState(user, pack.course.id);
    const arr = ["Objective", "Theory"];
    for (let i = 0; i < arr.length; i++) {
      const t = arr[i];
      const s = state.settings[t];
      if (s && s.topics) {
        const newTopics = [];
        for (let j = 0; j < s.topics.length; j++) {
          if (topics.indexOf(s.topics[j]) !== -1) newTopics.push(s.topics[j]);
        }
        s.topics = newTopics;
      }
    }
  }
  window.solutionAttemptId = null;
  window.reportPane = "overview";
  applyBranding();
  page = "dashboard";
  setActiveNav();
  render();
}
function normalizePack(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("The course pack must be a JSON object.");
  if (!raw.course || typeof raw.course !== "object" || Array.isArray(raw.course)) throw new Error("The pack is missing its course details.");
  const sourceCourse = raw.course;
  const name = String(sourceCourse.name || sourceCourse.title || "").trim();
  if (!name) throw new Error("Add a course name in course.name.");
  const id = String(sourceCourse.id || sourceCourse.code || name).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!id) throw new Error("The course needs a valid id or code.");
  if (id === DEFAULT_COURSE.course.id) throw new Error("The id gen101 is reserved for the built-in course.");
  if (raw.objective != null && !Array.isArray(raw.objective)) throw new Error("objective must be an array.");
  if (raw.theory != null && !Array.isArray(raw.theory)) throw new Error("theory must be an array.");
  const objective = (raw.objective || []).map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Objective question " + (index + 1) + " is invalid.");
    const q = { ...item };
    q.id = String(q.id || (id + "-O" + (index + 1))).trim();
    q.topic = String(q.topic || "General").trim();
    q.text = String(q.text || q.question || q.prompt || "").trim();
    q.options = Array.isArray(q.options) ? q.options.map((v) => String(v)) : [];
    if (!q.text) throw new Error("Objective question " + (index + 1) + " has no question text.");
    if (q.options.length < 2) throw new Error("Objective question " + (index + 1) + " needs at least two options.");
    if (!Number.isInteger(q.answer) && q.answer_text != null) q.answer = q.options.indexOf(String(q.answer_text));
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) throw new Error("Objective question " + (index + 1) + " has an invalid answer index.");
    q.difficulty = normDiff(q.difficulty);
    q.explanation = String(q.explanation || "");
    return q;
  });
  const theory = (raw.theory || []).map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Written question " + (index + 1) + " is invalid.");
    const q = { ...item };
    q.id = String(q.id || (id + "-T" + (index + 1))).trim();
    q.topic = String(q.topic || "General").trim();
    q.prompt = String(q.prompt || q.text || q.question || "").trim();
    if (!q.prompt) throw new Error("Written question " + (index + 1) + " has no question text.");
    q.parts = Array.isArray(q.parts) ? q.parts.map((v) => String(v)) : [];
    q.marks = Math.max(0, Number(q.marks) || 0);
    q.difficulty = normDiff(q.difficulty);
    q.marking_guidance = String(q.marking_guidance || "");
    return q;
  });
  const ids = new Set();
  for (const q of objective.concat(theory)) {
    if (ids.has(q.id)) throw new Error("Duplicate question id: " + q.id);
    ids.add(q.id);
  }
  const declaredTopics = Array.isArray(sourceCourse.topics) ? sourceCourse.topics.map((t) => String(t).trim()).filter(Boolean) : [];
  return {
    schemaVersion: 1,
    course: {
      id,
      code: String(sourceCourse.code || id.toUpperCase()).trim(),
      name,
      title: String(sourceCourse.title || name).trim(),
      icon: String(sourceCourse.icon || "📚"),
      description: String(sourceCourse.description || "").trim(),
      topics: [...new Set(declaredTopics)],
    },
    objective,
    theory,
  };
}

async function loadCourseFile(file) {
  if (!file) return;
  let text = await file.text();
  let raw;
  try {
    raw = JSON.parse(String(text).replace(/^\uFEFF/, ""));
  } catch (e) {
    alert("That file is not valid JSON: " + e.message);
    return;
  }
  let p;
  try {
    p = normalizePack(raw);
  } catch (e) {
    alert("Course pack rejected: " + e.message);
    return;
  }
  const existing = packs.find((x) => x.course.id === p.course.id);
  if (existing) {
    if (!confirm('A course pack with id "' + p.course.id + '" already exists. Replace it?')) return;
  }
  const next = packs.filter((x) => x.course.id !== p.course.id);
  next.push(p);
  if (!writePacks(next)) return;
  packs = next;
  alert('Loaded "' + p.course.name + '" (' + p.objective.length + ' objective, ' + p.theory.length + ' theory).');
  switchCourse(p.course.id);
}
function exportPack(id) {
  const p = findPack(id);
  if (!p) return;
  download(JSON.stringify(p, null, 2), p.course.id + "-course-pack.json");
}
function deletePack(id) {
  if (id === DEFAULT_COURSE.course.id) return;
  const p = packs.find((x) => x.course.id === id);
  if (!p) return;
  if (!confirm('Delete the stored course pack "' + p.course.name + '"? Attempts for it stay in this browser but it will leave the library.')) return;
  const next = packs.filter((x) => x.course.id !== id);
  if (!writePacks(next)) return;
  packs = next;
  if (pack.course.id === id) switchCourse(DEFAULT_COURSE.course.id);
  else render();
}
function resetProgress() {
  if (!confirm('Reset all saved attempts, reports and practice history for "' + pack.course.code + '"? This cannot be undone.')) return;
  state = freshState();
  save();
  alert("Progress reset for this course.");
  render();
}
function exportBackup() {
  const payload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    course: pack.course.id,
    state: state,
  };
  download(JSON.stringify(payload, null, 2), "progress-" + pack.course.id + ".json");
}
async function importBackup(file) {
  if (!file) return;
  let d = await file.text();
  try {
    d = JSON.parse(d.replace(/^\uFEFF/, ""));
  } catch (e) {
    alert("That backup is not valid JSON.");
    return;
  }
  if (d.course && d.course !== pack.course.id) {
    alert("This backup belongs to a different course (" + d.course + "). Switch to that course before restoring it.");
    return;
  }
  const s = d.state || d;
  if (!s || typeof s !== "object" || !Array.isArray(s.attempts)) {
    alert("That file does not look like an assessment backup (no attempts list).");
    return;
  }
  if (!confirm("Replace the saved progress for this course with the backup?")) return;
  state = normalizeState(s);
  save();
  alert("Backup restored.");
  render();
}

/* ---------------- help + navigation ---------------- */
function help() {
  let html = header("Help & Support", "How this studio works");
  html += '<div class="card">';
  html += '<h2>Cloud quizzes</h2>';
  html += '<p>Quizzes added through the AI quiz library are saved to your account. Your answers, timers, scores and attempts sync through Supabase, so you can continue on another device after signing in.</p>';
  html += '<h2>Course packs</h2>';
  html += '<p>The older Courses, Study and local assessment tools store their progress in this browser. Use the Courses page to export a backup before changing devices or clearing browser data.</p>';
  html += '<h2>Marking</h2>';
  html += '<p>Multiple-choice and true/false questions are marked automatically. Theory questions are not marked by the site; model answers are shown for review.</p>';
  html += '<h2>Sharing</h2>';
  html += '<p>Use a quiz share code to add an independent copy to your dashboard. Turning off sharing prevents new copies from being created; it does not delete copies already added by other students.</p>';
  html += "</div>";
  return html;
}
function aboutPage() {
  let html = header("About Assessment Studio", "One website. Any course. Any quiz.");
  html += '<section class="card about-story"><p>We built Assessment Studio because creating a separate webpage for every quiz was repetitive. We wanted one place where students can add AI-generated questions, practise with a timer, save progress and return to their work from any device.</p><p>It is designed by UCC students, for students, but it is an independent project and is <b>not an official University of Cape Coast website</b>.</p></section>';
  html += '<div class="about-builders"><article class="card about-builder"><div class="about-avatar" aria-hidden="true">P</div><h2>Piersalle</h2><p>Worked on the Supabase backend, accounts, cloud quiz library, recovery and sharing features.</p></article>';
  html += '<article class="card about-builder"><div class="about-avatar" aria-hidden="true">G</div><h2>Godfred</h2><p>Designed the original interface and visual starting point for the platform.</p></article></div>';
  html += '<section class="card about-feedback"><h2>Feedback</h2><p>Found a problem or have an idea? Send feedback through the project issue tracker.</p><a href="https://github.com/piersalledev1-blip/quiz/issues" target="_blank" rel="noopener noreferrer">Send feedback</a></section>';
  return html;
}
function go(p) {
  page = p;
  setActiveNav();
  const sidebar = document.querySelector(".sidebar");
  if (sidebar) sidebar.classList.remove("open");
  const backdrop = document.querySelector(".sidebar-backdrop");
  if (backdrop) backdrop.classList.remove("visible");
  render();
}
function setActiveNav() {
  const buttons = document.querySelectorAll("[data-page]");
  for (let i = 0; i < buttons.length; i++) {
    buttons[i].classList.toggle("active", buttons[i].dataset.page === page);
  }
}

function render() {
  const c = pack.course;
  let contentHtml = "";
  if (page === "courses") contentHtml = coursesPage();
  else if (page === "dashboard") contentHtml = dashboard();
  else if (page === "study" || page === "practice") contentHtml = practice();
  else if (page === "assessments") contentHtml = assessmentsPage();
  else if (page === "objective" || page === "theory") contentHtml = active(page === "objective" ? "Objective" : "Theory");
  else if (page === "results" || page === "reports") contentHtml = reports();
  else if (page === "solutions") contentHtml = solutions();
  else if (page === "settings" && window.assessmentSettingsPage) contentHtml = window.assessmentSettingsPage();
  else if (page === "about") contentHtml = aboutPage();
  else contentHtml = help();
  const contentEl = document.querySelector("#content");
  if (contentEl) {
    contentEl.innerHTML = contentHtml;
    contentEl.classList.remove("page-enter");
    void contentEl.offsetWidth;
    contentEl.classList.add("page-enter");
    if (page === "settings" && window.assessmentLoadSettings) window.assessmentLoadSettings();
  }
}

/* ---------------- wiring ---------------- */
const nav = document.querySelector("#nav");
if (nav) {
  nav.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-page]");
    if (b) go(b.dataset.page);
  });
}
const sidebarBottom = document.querySelector(".sidebar-bottom");
if (sidebarBottom) {
  sidebarBottom.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-page]");
    if (b) go(b.dataset.page);
  });
}
const siteFooter = document.querySelector("#siteFooter");
if (siteFooter) {
  siteFooter.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-page]");
    if (b) go(b.dataset.page);
  });
}
const content = document.querySelector("#content");
if (content) {
  content.addEventListener("input", (e) => {
    if (e.target.id === "response" && state.active) {
      state.active.answers[state.active.index] = e.target.value;
      save();
    }
  });
  content.addEventListener("input", (e) => {
    if (e.target.id === "count" || e.target.id === "time") updateTestOverview(page === "objective" ? "Objective" : "Theory");
  });
  content.addEventListener("change", (e) => {
    if (e.target.name === "answer" && state.active) {

state.active.answers[state.active.index] = Number(e.target.value);
      save();
      render();
    }
    if (e.target.id === "coursePackFile") {
      const f = e.target.files ? e.target.files[0] : null;
      e.target.value = "";
      if (f) loadCourseFile(f);
    }
    if (e.target.id === "backupFile") {
      const f = e.target.files ? e.target.files[0] : null;
      e.target.value = "";
      if (f) importBackup(f);
    }
  });
  content.addEventListener("dragover", (e) => {
    const z = e.target.closest("#courseDrop");
    if (z) {
      e.preventDefault();
      z.classList.add("dragover");
    }
  });
  content.addEventListener("dragleave", (e) => {
    const z = e.target.closest("#courseDrop");
    if (z) z.classList.remove("dragover");
  });
  content.addEventListener("drop", (e) => {
    const z = e.target.closest("#courseDrop");
    if (!z) return;
    e.preventDefault();
    z.classList.remove("dragover");
    const f = e.dataTransfer ? e.dataTransfer.files : null ? e.dataTransfer.files[0] : null;
    if (f) loadCourseFile(f);
  });
}
const themeToggle = document.querySelector("#themeToggle");
if (themeToggle) {
  themeToggle.onclick = () => {
    document.body.classList.toggle("dark");
    localStorage.setItem(AS_THEME, document.body.classList.contains("dark") ? "dark" : "light");
  };
}
const menuToggle = document.querySelector("#menuToggle");
if (menuToggle) menuToggle.onclick = () => {
  const sidebar = document.querySelector(".sidebar");
  const backdrop = document.querySelector(".sidebar-backdrop");
  if (!sidebar) return;
  const open = !sidebar.classList.contains("open");
  sidebar.classList.toggle("open", open);
  if (backdrop) backdrop.classList.toggle("visible", open);
  menuToggle.setAttribute("aria-expanded", String(open));
};
const backdrop = document.querySelector(".sidebar-backdrop");
if (backdrop) backdrop.addEventListener("click", () => {
  document.querySelector(".sidebar")?.classList.remove("open");
  backdrop.classList.remove("visible");
  if (menuToggle) menuToggle.setAttribute("aria-expanded", "false");
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    document.querySelector(".sidebar")?.classList.remove("open");
    if (backdrop) backdrop.classList.remove("visible");
    if (menuToggle) menuToggle.setAttribute("aria-expanded", "false");
  }
});
window.go = go;
window.solutionTypeSet = solutionTypeSet;
window.solutionAttemptSet = solutionAttemptSet;
window.practiceStart = practiceStart;
window.practiceAnswer = practiceAnswer;
window.practiceNext = practiceNext;
window.practiceRetryMissed = practiceRetryMissed;
window.practiceReviewMissed = practiceReviewMissed;
window.practiceExit = practiceExit;
window.startTest = startTest;
window.jump = jump;
window.prevQ = prevQ;
window.nextQ = nextQ;
window.submitAttempt = submitAttempt;
window.review = review;
window.exportAI = exportAI;
window.importAI = importAI;
window.reportTab = reportTab;
window.objectiveDetailedReport = objectiveDetailedReport;
window.theoryDetailedReport = theoryDetailedReport;
window.approveReport = approveReport;
window.settingsTab = settingsTab;
window.switchCourse = switchCourse;
window.exportPack = exportPack;
window.deletePack = deletePack;
window.resetProgress = resetProgress;
window.exportBackup = exportBackup;
window.normalizePack = normalizePack;
window.loadCourseFile = loadCourseFile;

/* ---------------- boot ---------------- */
applyPack(findPack(localStorage.getItem(AS_ACTIVE)) || DEFAULT_COURSE);
applyBranding();
if (localStorage.getItem(AS_THEME) === "dark") document.body.classList.add("dark");
if (user) {
  state = loadProfileState(user, pack.course.id);
  const login = document.querySelector("#login");
  const app = document.querySelector("#app");
  if (login) login.classList.add("hidden");
  render();
} else {
  const app = document.querySelector("#app");
  const gate = document.querySelector("#authGate");
  if (app) app.classList.add("hidden");
  if (gate) gate.classList.remove("hidden");
  render();
}
setInterval(() => {
  if (state.active) {
    capture();
    save();
    const t = document.querySelector("#timer");
    if (t) t.textContent = timeFmt(state.active.deadline - Date.now());
    const sb = document.querySelector(".submit-center");
    if (sb) sb.classList.toggle("hidden", !submitVisible(state.active));
    if (Date.now() >= state.active.deadline) submitAttempt(true);
  }
}, 1000);