(() => {
  const PROJECT_URL = "https://pmltlbgaazgfkhgxsaxu.supabase.co";
  const PUBLISHABLE_KEY = "sb_publishable_PLTDroAZJ0umLWZLUyzXyA_pAiMUQPg";
  const gate = document.querySelector("#authGate");
  const app = document.querySelector("#app");
  const form = document.querySelector("#authForm");
  if (!gate || !form) return;
  let mode = "login";
  const $ = (id) => document.getElementById(id);
  const message = (text, error = false) => {
    $("authMessage").textContent = text;
    $("authMessage").classList.toggle("error", error);
  };
  const setBusy = (busy) => {
    $("authSubmit").disabled = busy;
    $("authSubmit").textContent = busy ? "Please wait..." : mode === "login" ? "Sign in" : "Create account";
  };
  const showApp = (user, session) => {
    localStorage.setItem("as_user", user.displayName || user.username);
    localStorage.setItem("as_user_id", user.id);
    localStorage.setItem("as_access_token", session.access_token);
    localStorage.setItem("as_refresh_token", session.refresh_token);
    localStorage.setItem("as_token_expiry", String(session.expires_at || Math.floor(Date.now()/1000) + session.expires_in));
    location.reload();
  };
  async function request(action, payload = {}) {
    const token = localStorage.getItem("as_access_token");
    const response = await fetch(PROJECT_URL + "/functions/v1/account", {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/json", "apikey": PUBLISHABLE_KEY,
        ...(token ? { "Authorization": "Bearer " + token } : {}) },
      body: JSON.stringify({ action, ...payload }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Something went wrong. Try again.");
    return result;
  }
  function switchMode() {
    mode = mode === "login" ? "signup" : "login";
    $("authHeading").textContent = mode === "login" ? "Welcome back" : "Create your account";
    $("authIntro").textContent = mode === "login"
      ? "Sign in to access your quizzes and saved progress."
      : "Use your name and a password. No email required.";
    $("authSubmit").textContent = mode === "login" ? "Sign in" : "Create account";
    $("authPassword").autocomplete = mode === "login" ? "current-password" : "new-password";
    $("authSwitchText").textContent = mode === "login" ? "New here?" : "Already have an account?";
    $("authSwitch").textContent = mode === "login" ? "Create an account" : "Sign in";
    message("");
  }
  $("authSwitch").addEventListener("click", switchMode);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const username = $("authUsername").value.trim().toLowerCase();
    const password = $("authPassword").value;
    if (!/^[a-z0-9][a-z0-9._-]{2,23}$/.test(username)) {
      message("Use 3–24 letters, numbers, dots, underscores or hyphens for your name.", true);
      return;
    }
    setBusy(true); message("");
    try {
      const result = await request(mode === "login" ? "login" : "signup", {
        username, password, displayName: $("authUsername").value.trim(),
      });
      showApp(result.user, result.session);
    } catch (error) {
      message(error.message, true); setBusy(false);
    }
  });
  window.assessmentAccountRequest = async (action, payload = {}) => {
    const token = localStorage.getItem("as_access_token");
    if (!token) throw new Error("Sign in to continue.");
    const response = await fetch(PROJECT_URL + "/functions/v1/account", {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/json", "apikey": PUBLISHABLE_KEY, "Authorization": "Bearer " + token },
      body: JSON.stringify({ action, ...payload }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Could not complete that account action.");
    return result;
  };
  window.assessmentCloudRequest = async (action, payload = {}) => {
    const token = localStorage.getItem("as_access_token");
    if (!token) throw new Error("Sign in to continue.");
    const response = await fetch(PROJECT_URL + "/functions/v1/quiz", {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/json", "apikey": PUBLISHABLE_KEY, "Authorization": "Bearer " + token },
      body: JSON.stringify({ action, ...payload }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Could not complete that action.");
    return result;
  };
  const logout = document.querySelector("#logoutBtn");
  if (logout) logout.addEventListener("click", async () => {
    const token = localStorage.getItem("as_access_token");
    if (token) {
      try { await fetch(PROJECT_URL + "/auth/v1/logout", { method: "POST", cache: "no-store",
        headers: { "apikey": PUBLISHABLE_KEY, "Authorization": "Bearer " + token } }); } catch (_error) {}
    }
    ["as_user","as_user_id","as_access_token","as_refresh_token","as_token_expiry"].forEach((k) => localStorage.removeItem(k));
    location.reload();
  });
  async function validateSession() {
    const refresh = localStorage.getItem("as_refresh_token");
    let access = localStorage.getItem("as_access_token");
    if (!access || !refresh) {
      if (app) app.classList.add("hidden");
      gate.classList.remove("hidden");
      return false;
    }
    try {
      const expiry = Number(localStorage.getItem("as_token_expiry") || 0);
      if (expiry < Math.floor(Date.now()/1000) + 60) {
        const response = await fetch(PROJECT_URL + "/auth/v1/token?grant_type=refresh_token", {
          method: "POST", cache: "no-store",
          headers: { "Content-Type": "application/json", "apikey": PUBLISHABLE_KEY },
          body: JSON.stringify({ refresh_token: refresh }),
        });
        if (!response.ok) throw new Error("Session expired");
        const session = await response.json();
        localStorage.setItem("as_access_token", session.access_token);
        localStorage.setItem("as_refresh_token", session.refresh_token);
        localStorage.setItem("as_token_expiry", String(session.expires_at || Math.floor(Date.now()/1000) + session.expires_in));
        access = session.access_token;
      }
      const response = await fetch(PROJECT_URL + "/auth/v1/user", {
        cache: "no-store", headers: { "apikey": PUBLISHABLE_KEY, "Authorization": "Bearer " + access },
      });
      if (!response.ok) throw new Error("Session expired");
      const current = await response.json();
      if (current.id !== localStorage.getItem("as_user_id")) throw new Error("Account mismatch");
      if (app) app.classList.remove("hidden");
      gate.classList.add("hidden");
      return true;
    } catch (_error) {
      ["as_user","as_user_id","as_access_token","as_refresh_token","as_token_expiry"].forEach((k) => localStorage.removeItem(k));
      if (app) app.classList.add("hidden");
      gate.classList.remove("hidden");
      message("Your session expired. Please sign in again.", true);
      return false;
    }
  }
  validateSession().then((valid) => {
    if (valid) window.dispatchEvent(new Event("assessment:authenticated"));
  });
})();