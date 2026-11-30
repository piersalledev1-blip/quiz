(() => {
  const STATES = new Set(["idle", "attentive", "listening", "thinking", "creating", "needsInfo", "success", "error", "asleep"]);
  const faces = new Set();
  const target = { x: 0, y: 0 };
  const gaze = { x: 0, y: 0 };
  let state = "idle";
  let stateUntil = 0;
  let idleTargetUntil = 0;
  let interactionTarget = null;
  let pointer = null;
  let pointerExpiresAt = 0;
  let lastActivity = Date.now();
  let blinkUntil = 0;
  let doubleBlink = false;
  let nextBlink = 0;
  let nextGlance = 0;
  let nextStunt = 0;
  let stunt = null;
  let raf = 0;
  let hidden = document.hidden;
  let reducedMotion = false;
  let typingUntil = 0;

  const clamp = (value, min = -1, max = 1) => Math.max(min, Math.min(max, value));
  const random = (min, max) => min + Math.random() * (max - min);
  const isMobile = () => window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 700;
  const now = () => performance.now();

  function setNextBlink() {
    nextBlink = now() + random(3000, 7000);
  }

  function setNextGlance() {
    nextGlance = now() + random(2000, 6000);
  }

  function setNextStunt() {
    nextStunt = now() + random(12000, 24000);
  }

  function visibleFace() {
    return [...faces].find((face) => face.offsetWidth && face.offsetHeight && !face.closest("[hidden]")) || [...faces][0];
  }

  function announce(message) {
    document.querySelectorAll(".assistant-face-status").forEach((node) => { node.textContent = message; });
  }

  function stateMessage(next) {
    return {
      attentive: "Assessment Studio AI is paying attention.",
      listening: "Assessment Studio AI is listening.",
      thinking: "Assessment Studio AI is thinking.",
      creating: "Assessment Studio AI is creating your quiz.",
      needsInfo: "Assessment Studio AI needs a little more information.",
      success: "Assessment Studio AI has a quiz draft ready.",
      error: "Assessment Studio AI needs attention.",
      asleep: "Assessment Studio AI is resting. Interact to wake it.",
      idle: "Assessment Studio AI is ready."
    }[next] || "Assessment Studio AI is ready.";
  }

  function setState(next) {
    const normalized = STATES.has(next) ? next : "idle";
    state = normalized;
    if (normalized !== "idle") stunt = null;
    lastActivity = Date.now();
    stateUntil = now() + (normalized === "success" || normalized === "error" ? 1800 : 0);
    if (normalized !== "asleep") {
      interactionTarget = null;
      if (normalized === "attentive" || normalized === "listening" || normalized === "needsInfo") {
        target.x = normalized === "needsInfo" ? 0 : target.x;
        target.y = normalized === "needsInfo" ? -0.55 : 0;
      } else if (normalized === "idle" || normalized === "success") {
        target.x = 0; target.y = 0;
      }
    }
    faces.forEach((face) => face.dataset.state = normalized);
    announce(stateMessage(normalized));
    wake();
  }

  function wake() {
    lastActivity = Date.now();
    if (state === "asleep") setState("attentive");
  }

  function pointForElement(element) {
    const face = visibleFace();
    if (!face || !element?.getBoundingClientRect) return null;
    const faceRect = face.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    const fx = faceRect.left + faceRect.width / 2;
    const fy = faceRect.top + faceRect.height / 2;
    return {
      x: clamp((rect.left + rect.width / 2 - fx) / Math.max(faceRect.width * 1.4, 1)),
      y: clamp((rect.top + rect.height / 2 - fy) / Math.max(faceRect.height * 1.4, 1))
    };
  }

  function lookAt(element) {
    const point = pointForElement(element);
    if (!point) return;
    lastActivity = Date.now();
    if (state === "asleep") setState("attentive");
    if (!reducedMotion) interactionTarget = { ...point, until: now() + 1500 };
    wake();
  }

  function isNearClosedLauncher(x, y) {
    if (document.body.classList.contains("ai-widget-open")) return false;
    const launcher = document.querySelector(".ai-widget-launcher");
    if (!launcher) return false;
    const rect = launcher.getBoundingClientRect();
    const nearestX = clamp(x, rect.left, rect.right);
    const nearestY = clamp(y, rect.top, rect.bottom);
    return Math.hypot(x - nearestX, y - nearestY) <= 150;
  }

  function setGazeFromPointer() {
    if (reducedMotion || !pointer || pointerExpiresAt < now() || typingUntil > now()) return false;
    // Only react around the collapsed launcher. Do not track movement across the page
    // or the face/avatar while the assistant panel is open.
    if (document.body.classList.contains("ai-widget-open")) return false;
    const launcher = document.querySelector(".ai-widget-launcher");
    const face = launcher?.querySelector(".assistant-face-launcher");
    if (!launcher || !face) return false;
    const launcherRect = launcher.getBoundingClientRect();
    const cx = launcherRect.left + launcherRect.width / 2;
    const cy = launcherRect.top + launcherRect.height / 2;
    const nearX = clamp(pointer.x, launcherRect.left - 150, launcherRect.right + 150);
    const nearY = clamp(pointer.y, launcherRect.top - 150, launcherRect.bottom + 150);
    if (Math.hypot(pointer.x - nearX, pointer.y - nearY) > 150) return false;
    const faceRect = face.getBoundingClientRect();
    const dx = pointer.x - (faceRect.left + faceRect.width / 2);
    const dy = pointer.y - (faceRect.top + faceRect.height / 2);
    stunt = null;
    target.x = clamp(dx / 150);
    target.y = clamp(dy / 130);
    return true;
  }

  function chooseIdleGlance() {
    if (state !== "idle" || typingUntil > now() || reducedMotion) return;
    target.x = random(-0.72, 0.72);
    target.y = random(-0.48, 0.42);
    idleTargetUntil = now() + random(650, 1500);
    setNextGlance();
  }

  function neutralizeIdleGlance() {
    if (idleTargetUntil && now() > idleTargetUntil) {
      target.x *= 0.78;
      target.y *= 0.78;
      if (Math.abs(target.x) < 0.03 && Math.abs(target.y) < 0.03) { target.x = 0; target.y = 0; idleTargetUntil = 0; }
    }
  }

  function lerp(a, b, amount) {
    return a + (b - a) * amount;
  }

  function pathPoint(points, progress) {
    const scaled = clamp(progress, 0, 1) * (points.length - 1);
    const index = Math.min(points.length - 2, Math.floor(scaled));
    const amount = scaled - index;
    return { x: lerp(points[index].x, points[index + 1].x, amount), y: lerp(points[index].y, points[index + 1].y, amount) };
  }

  function chooseStunt() {
    if (state !== "idle" || typingUntil > now() || reducedMotion || stunt) return;
    const names = ["dart", "peek", "orbit", "bounce"];
    const name = names[Math.floor(Math.random() * names.length)];
    const duration = name === "orbit" ? 1500 : 1250;
    stunt = { name, started: now(), until: now() + duration, side: Math.random() < 0.5 ? -1 : 1 };
    setNextStunt();
  }

  function updateStunt(timestamp) {
    if (!stunt || timestamp >= stunt.until) { stunt = null; return false; }
    const progress = (timestamp - stunt.started) / (stunt.until - stunt.started);
    const eased = progress < 0.5 ? progress * 2 : (1 - progress) * 2;
    if (stunt.name === "dart") {
      const point = pathPoint([{ x: 0, y: 0 }, { x: stunt.side * .82, y: -.54 }, { x: -stunt.side * .7, y: .36 }, { x: 0, y: 0 }], progress);
      target.x = point.x; target.y = point.y;
    } else if (stunt.name === "peek") {
      target.x = stunt.side * lerp(.05, .88, eased); target.y = lerp(.05, -.22, eased);
    } else if (stunt.name === "orbit") {
      target.x = Math.cos(progress * Math.PI * 4) * .62; target.y = Math.sin(progress * Math.PI * 4) * .42;
    } else if (stunt.name === "bounce") {
      target.x = Math.sin(progress * Math.PI * 2) * .22; target.y = -.18 - Math.sin(progress * Math.PI) * .7;
    }
    return true;
  }

  function startBlink() {
    if (state === "asleep" || typingUntil > now()) return;
    blinkUntil = now() + (reducedMotion ? 620 : 150);
    doubleBlink = !reducedMotion && Math.random() < 0.15;
    setNextBlink();
  }

  function updateSleepState() {
    const idleFor = Date.now() - lastActivity;
    if (idleFor > 180000 && state === "idle") setState("asleep");
  }

  function renderFace(face) {
    const blink = state === "asleep" || now() < blinkUntil;
    const droop = state === "asleep" || (Date.now() - lastActivity > 60000 && state === "idle");
    face.style.setProperty("--gaze-x", gaze.x.toFixed(3));
    face.style.setProperty("--gaze-y", gaze.y.toFixed(3));
    face.classList.toggle("is-blinking", blink);
    face.classList.toggle("is-droopy", droop);
    face.classList.toggle("is-double-blink", doubleBlink && now() < blinkUntil);
    face.classList.toggle("is-stunting", Boolean(stunt));
    face.dataset.stunt = stunt?.name || "none";
    const stuntProgress = stunt ? clamp((now() - stunt.started) / (stunt.until - stunt.started)) : 0;
    face.style.setProperty("--stunt-rotate", stunt?.name === "orbit" ? `${Math.round(stuntProgress * 720)}deg` : "0deg");
    face.style.setProperty("--stunt-y", stunt?.name === "bounce" ? `${Math.round(-Math.sin(stuntProgress * Math.PI) * 8)}px` : "0px");
    face.style.setProperty("--stunt-scale", stunt?.name === "bounce" ? `${(1 + Math.sin(stuntProgress * Math.PI) * .06).toFixed(3)}` : "1");
  }

  function tick() {
    raf = 0;
    if (hidden) return;
    const timestamp = now();
    updateSleepState();
    if (stateUntil && timestamp > stateUntil && (state === "success" || state === "error")) setState("idle");
    if (timestamp > nextStunt) chooseStunt();
    if (state === "asleep") { target.x = 0; target.y = 0; }
    else if (interactionTarget && timestamp < interactionTarget.until) { target.x = interactionTarget.x; target.y = interactionTarget.y; }
    else if (!setGazeFromPointer()) {
      if (!updateStunt(timestamp)) {
        if (timestamp > nextGlance) chooseIdleGlance();
        neutralizeIdleGlance();
        if (state === "needsInfo") { target.x = 0; target.y = -0.55; }
        if (state === "thinking" && !reducedMotion) {
          // A deliberate, searching gaze while an actual AI request is pending.
          target.x = Math.sin(timestamp / 760) * 0.42;
          target.y = -0.24 + Math.sin(timestamp / 1150) * 0.12;
        }
        if (state === "creating" && !reducedMotion) {
          // Focused downward glances while the quiz is being saved.
          target.x = Math.sin(timestamp / 920) * 0.2;
          target.y = 0.28 + Math.sin(timestamp / 680) * 0.08;
        }
        if (state === "success") { target.x *= 0.88; target.y = -0.18; }
      }
    }
    if (!reducedMotion && timestamp > nextBlink && typingUntil < timestamp) startBlink();
    if (doubleBlink && timestamp > blinkUntil + 180) { doubleBlink = false; blinkUntil = timestamp + 120; }
    gaze.x += (target.x - gaze.x) * (reducedMotion ? 0.18 : 0.09);
    gaze.y += (target.y - gaze.y) * (reducedMotion ? 0.18 : 0.09);
    faces.forEach(renderFace);
    raf = requestAnimationFrame(tick);
  }

  function svg() {
    return '<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><circle class="assistant-face-orb" cx="50" cy="50" r="47"></circle><g class="assistant-face-eye assistant-face-eye-left"><ellipse cx="34" cy="48" rx="13" ry="11"></ellipse><circle class="assistant-face-pupil" cx="34" cy="48" r="5"></circle><rect class="assistant-face-lid" x="21" y="36" width="26" height="24" rx="12"></rect></g><g class="assistant-face-eye assistant-face-eye-right"><ellipse cx="66" cy="48" rx="13" ry="11"></ellipse><circle class="assistant-face-pupil" cx="66" cy="48" r="5"></circle><rect class="assistant-face-lid" x="53" y="36" width="26" height="24" rx="12"></rect></g></svg>';
  }

  function refresh() {
    document.querySelectorAll(".assistant-face").forEach((face) => {
      if (!face.querySelector("svg")) face.innerHTML = svg();
      faces.add(face);
      face.dataset.state = state;
      renderFace(face);
    });
    faces.forEach((face) => { if (!document.documentElement.contains(face)) faces.delete(face); });
    if (!raf && !hidden) raf = requestAnimationFrame(tick);
  }

  document.addEventListener("pointermove", (event) => {
    // Pointer movement is sampled only as a short-lived target; gaze logic decides
    // whether it is close enough to the closed launcher to respond.
    pointer = { x: event.clientX, y: event.clientY };
    pointerExpiresAt = now() + (event.pointerType === "touch" ? 900 : 1400);
  }, { passive: true });
  document.addEventListener("pointerdown", (event) => {
    const face = event.target.closest?.(".assistant-face, .ai-widget-launcher");
    if (!face) return;
    pointer = { x: event.clientX, y: event.clientY };
    pointerExpiresAt = now() + 1800;
    setState("attentive");
    if (!reducedMotion) {
      interactionTarget = { x: clamp((event.clientX - innerWidth / 2) / (innerWidth / 2)), y: clamp((event.clientY - innerHeight / 2) / (innerHeight / 2)), until: now() + 650 };
      // A small blink-and-bounce makes a direct tap feel acknowledged.
      blinkUntil = now() + 150;
      doubleBlink = false;
      stunt = { name: "bounce", started: now(), until: now() + 520, side: 1 };
    }
    lastActivity = Date.now();
  });
  document.addEventListener("focusin", (event) => { if (event.target.matches?.("#aiWidgetPrompt, #assistantPrompt")) { typingUntil = now() + 1200; setState("listening"); lookAt(event.target); } });
  document.addEventListener("input", (event) => { if (event.target.matches?.("#aiWidgetPrompt, #assistantPrompt")) { typingUntil = now() + 1600; setState("listening"); lookAt(event.target); } });
  document.addEventListener("visibilitychange", () => { hidden = document.hidden; if (hidden) { cancelAnimationFrame(raf); raf = 0; } else { wake(); refresh(); } });
  window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener?.("change", (event) => { reducedMotion = event.matches; });
  reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  setNextBlink(); setNextGlance(); setNextStunt();

  window.assistantFace = { setState, lookAt, refresh, wake };
  const observer = new MutationObserver(refresh);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  refresh();
})();
