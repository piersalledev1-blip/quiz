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
    const el = $("authMessage");
    if (el) { el.textContent = text; el.classList.toggle("error", error); }
  };
  const setBusy = (busy) => {
    $("authSubmit").disabled = busy;
    $("authSubmit").textContent = busy ? "Please wait..." : mode === "login" ? "Sign in" : "Create account";
  };
  const saveSession = (session, user) => {
    if (!session || !session.access_token || !session.refresh_token) return false;
    localStorage.setItem("as_user", user?.user_metadata?.display_name || user?.email || "Student");
    localStorage.setItem("as_user_id", user?.id || "");
    if (user?.email && !user.email.endsWith("@accounts.assessment-studio.invalid")) localStorage.setItem("as_user_email", user.email);
    if (user?.user_metadata?.contact_email) localStorage.setItem("as_user_contact_email", user.user_metadata.contact_email);
    if (user?.user_metadata?.username) localStorage.setItem("as_user_username", user.user_metadata.username);
    localStorage.setItem("as_access_token", session.access_token);
    localStorage.setItem("as_refresh_token", session.refresh_token);
    localStorage.setItem("as_token_expiry", String(session.expires_at || Math.floor(Date.now()/1000) + session.expires_in));
    return true;
  };
  const clearSession = () => ["as_user","as_user_id","as_user_email","as_user_contact_email","as_user_username","as_access_token","as_refresh_token","as_token_expiry"].forEach((k) => localStorage.removeItem(k));
  async function authRequest(path, method, body, token) {
    const response = await fetch(PROJECT_URL + "/auth/v1/" + path, {
      method, cache: "no-store",
      headers: { "Content-Type": "application/json", "apikey": PUBLISHABLE_KEY,
        ...(token ? { "Authorization": "Bearer " + token } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.msg || result.message || result.error_description || result.error || "Authentication failed. Please try again.");
    return result;
  }
  async function syncProfile(session, displayName) {
    const response = await fetch(PROJECT_URL + "/functions/v1/account", {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/json", "apikey": PUBLISHABLE_KEY, "Authorization": "Bearer " + session.access_token },
      body: JSON.stringify({ action: "sync_profile", displayName }),
    });
    if (!response.ok) throw new Error("Signed in, but your profile could not be loaded. Please try again.");
    const result = await response.json();
    if (result.user?.displayName) localStorage.setItem("as_user", result.user.displayName);
    if (result.user?.id) localStorage.setItem("as_user_id", result.user.id);
    if (result.user?.contactEmail) localStorage.setItem("as_user_contact_email", result.user.contactEmail);
    else localStorage.removeItem("as_user_contact_email");
    if (result.user?.username) localStorage.setItem("as_user_username", result.user.username);
  }
  const showApp = () => location.reload();
  function renderResetPassword() {
    mode = "recovery";
    $("authHeading").textContent = "Choose a new password";
    $("authIntro").textContent = "Your email link is verified. Set a new password for your account.";
    $("authFields").innerHTML = '<label for="authNewPassword">New password</label><input id="authNewPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password" required placeholder="At least 8 characters"><label for="authConfirmPassword">Confirm new password</label><input id="authConfirmPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password" required placeholder="Enter it again">';
    $("authSubmit").textContent = "Update password";
    $("authSwitchRow").classList.add("hidden");
    $("authForgotRow").classList.add("hidden");
    form.onsubmit = async (event) => {
      event.preventDefault();
      const next = $("authNewPassword").value;
      if (next !== $("authConfirmPassword").value) return message("The passwords do not match.", true);
      if (next.length < 8) return message("Use at least 8 characters.", true);
      setBusy(true); message("");
      try {
        const token = localStorage.getItem("as_access_token");
        await authRequest("user", "PUT", { password: next }, token);
        message("Password updated. You can now sign in.");
        clearSession();
        history.replaceState(null, "", location.pathname + location.search);
        setTimeout(() => { mode = "login"; location.reload(); }, 1000);
      } catch (error) { message(error.message, true); setBusy(false); }
    };
  }
  function renderAuthFields() {
    const signupFields = mode === "signup"
      ? '<label for="authDisplayName">Your name</label><input id="authDisplayName" name="displayName" autocomplete="name" maxlength="60" required placeholder="Enter your full name"><label for="authEmail">Email address <span class="optional-label">(Optional)</span></label><input id="authEmail" name="email" type="email" inputmode="email" autocomplete="email" maxlength="254" placeholder="you@example.com"><small class="auth-help">Optional. Saved as contact information only. It is not needed to sign in and cannot be used to recover a forgotten password.</small>'
      : '<label for="authEmail">Username or email</label><input id="authEmail" name="identifier" type="text" autocomplete="username" maxlength="254" required placeholder="Enter your username or email">';
    $("authFields").innerHTML = signupFields + '<label for="authPassword">Password</label><input id="authPassword" name="password" type="password" autocomplete="' + (mode === "login" ? "current-password" : "new-password") + '" minlength="8" maxlength="128" required placeholder="At least 8 characters">';
    $("authForgotRow").classList.toggle("hidden", mode !== "login");
    $("authSwitchText").textContent = mode === "login" ? "New here?" : "Already have an account?";
    $("authSwitch").textContent = mode === "login" ? "Create an account" : "Sign in";
    $("authSwitchRow").classList.remove("hidden");
    $("authSubmit").textContent = mode === "login" ? "Sign in" : "Create account";
  }
  function switchMode() {
    mode = mode === "login" ? "signup" : "login";
    $("authHeading").textContent = mode === "login" ? "Welcome back" : "Create your account";
    $("authIntro").textContent = mode === "login"
      ? "Sign in with your username or email address and password."
      : "Create an account with your name and password. Email is optional.";
    renderAuthFields(); message("");
  }
  $("authSwitch").addEventListener("click", switchMode);
  $("authForgot").addEventListener("click", async () => {
    const email = $("authEmail").value.trim();
    if (!email || !email.includes("@")) return message("Enter the email address linked to your account to reset your password.", true);
    $("authForgot").disabled = true;
    try {
      const redirect = location.origin + location.pathname;
      await authRequest("recover?redirect_to=" + encodeURIComponent(redirect), "POST", { email });
      message("If an account exists for that email, a password reset link will be sent. Check your inbox and spam folder.");
    } catch (error) { message(error.message, true); }
    finally { $("authForgot").disabled = false; }
  });
  form.addEventListener("submit", async (event) => {
    if (mode === "recovery") return;
    event.preventDefault();
    const identifier = $("authEmail").value.trim();
    const email = identifier.toLowerCase();
    const password = $("authPassword").value;
    if (mode === "signup" && email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return message("Enter a valid email address or leave it blank.", true);
    if (password.length < 8) return message("Use a password with at least 8 characters.", true);
    setBusy(true); message("");
    try {
      if (mode === "signup") {
        const displayName = $("authDisplayName").value.trim();
        if (!displayName) return message("Enter your name to create an account.", true);
        const response = await fetch(PROJECT_URL + "/functions/v1/account", {
          method: "POST", cache: "no-store",
          headers: { "Content-Type": "application/json", "apikey": PUBLISHABLE_KEY },
          body: JSON.stringify({ action: "create_account", displayName, contactEmail: email, password }),
        });
        const created = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(created.error || "Your account could not be created.");
        saveSession(created.session, { id: created.user.id, user_metadata: { display_name: created.user.displayName, username: created.user.username, contact_email: created.user.contactEmail } });
        await syncProfile(created.session, created.user.displayName);
        return showApp();
      } else if (identifier.includes("@")) {
        const result = await authRequest("token?grant_type=password", "POST", { email, password });
        saveSession(result, result.user);
        await syncProfile(result, result.user?.user_metadata?.display_name || email.split("@")[0]);
        showApp();
      } else {
        const result = await usernameLogin(identifier, password);
        saveSession(result.session, { id: result.user.id, email: result.user.email, user_metadata: { display_name: result.user.displayName, username: result.user.username } });
        await syncProfile(result.session, result.user.displayName);
        showApp();
      }
    } catch (error) { message(error.message, true); setBusy(false); }
  });
  async function usernameLogin(username, password) {
    const response = await fetch(PROJECT_URL + "/functions/v1/account", {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/json", "apikey": PUBLISHABLE_KEY },
      body: JSON.stringify({ action: "username_login", username, password }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Those username and password details could not be verified.");
    return result;
  }
  window.assessmentAuthRequest = authRequest;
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
  window.assessmentUpdateContactEmail = async (contactEmail) => {
    const result = await window.assessmentAccountRequest("update_contact_email", { contactEmail });
    if (result.contactEmail) localStorage.setItem("as_user_contact_email", result.contactEmail);
    else localStorage.removeItem("as_user_contact_email");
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
    clearSession(); location.reload();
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
        const session = await authRequest("token?grant_type=refresh_token", "POST", { refresh_token: refresh });
        saveSession(session, { id: localStorage.getItem("as_user_id"), user_metadata: { display_name: localStorage.getItem("as_user") } });
        access = session.access_token;
      }
      const current = await authRequest("user", "GET", null, access);
      if (current.id !== localStorage.getItem("as_user_id")) throw new Error("Account mismatch");
      if (current.email && !current.email.endsWith("@accounts.assessment-studio.invalid")) localStorage.setItem("as_user_email", current.email);
      if (current.user_metadata?.contact_email) localStorage.setItem("as_user_contact_email", current.user_metadata.contact_email);
      if (app) app.classList.remove("hidden");
      gate.classList.add("hidden");
      return true;
    } catch (_error) {
      clearSession();
      if (app) app.classList.add("hidden");
      gate.classList.remove("hidden");
      message("Your session expired. Please sign in again.", true);
      return false;
    }
  }
  async function handleAuthRedirect() {
    const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
    const access = hash.get("access_token");
    const refresh = hash.get("refresh_token");
    const type = hash.get("type");
    if (!access || !refresh) return false;
    const session = { access_token: access, refresh_token: refresh, expires_in: Number(hash.get("expires_in") || 3600), expires_at: Number(hash.get("expires_at") || Math.floor(Date.now()/1000) + Number(hash.get("expires_in") || 3600)) };
    const user = await authRequest("user", "GET", null, access);
    saveSession(session, user);
    history.replaceState(null, "", location.pathname + location.search);
    if (type === "recovery") {
      gate.classList.remove("hidden");
      if (app) app.classList.add("hidden");
      renderResetPassword();
      return true;
    }
    await syncProfile(session, user.user_metadata?.display_name || user.email?.split("@")[0]);
    showApp();
    return true;
  }
  renderAuthFields();
  handleAuthRedirect().then((handled) => {
    if (!handled) validateSession().then((valid) => {
      if (valid) window.dispatchEvent(new Event("assessment:authenticated"));
    });
  }).catch((error) => {
    clearSession(); gate.classList.remove("hidden"); if (app) app.classList.add("hidden");
    message(error.message || "Could not verify the email link. Request a new one.", true);
  });
})();