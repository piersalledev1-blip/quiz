import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
};
function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function usernameBase(name: string) {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 15) || "student";
}
async function availableUsername(admin: ReturnType<typeof createClient>, displayName: string) {
  const base = usernameBase(displayName);
  for (let attempt = 0; attempt < 20; attempt++) {
    const random = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
    const candidate = (base.slice(0, 17) + String(random).padStart(6, "0")).slice(0, 23);
    const { data, error } = await admin.from("profiles").select("id").eq("username", candidate).maybeSingle();
    if (error) throw new Error("A username could not be assigned. Please try again.");
    if (!data) return candidate;
  }
  throw new Error("A username could not be assigned. Please try again.");
}


function randomHex(bytes: number) {
  const value = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(value).map((v) => v.toString(16).padStart(2, "0")).join("");
}
function fromHex(value: string) {
  return new Uint8Array((value.match(/.{2}/g) || []).map((v) => parseInt(v, 16)));
}
async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((v) => v.toString(16).padStart(2, "0")).join("");
}
async function answerHash(answer: string, salt: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(answer.trim().normalize("NFKC").toLowerCase()), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromHex(salt), iterations: 160000, hash: "SHA-256" }, key, 256);
  return Array.from(new Uint8Array(bits)).map((v) => v.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function enforceRateLimit(admin: ReturnType<typeof createClient>, action: string, identifier: string) {
  const normalized = identifier.trim().toLowerCase().slice(0, 254) || "missing";
  const keyHash = await sha256Hex("assessment-studio:" + action + ":" + normalized);
  const { data, error } = await admin.rpc("consume_account_rate_limit", {
    p_key_hash: keyHash,
    p_max_attempts: 8,
    p_window_seconds: 900,
  }).maybeSingle();
  if (error || !data) return { allowed: false, retryAfter: 60, unavailable: true };
  return {
    allowed: !!data.allowed,
    retryAfter: Number(data.retry_after_seconds || 0),
    unavailable: false,
  };
}

async function recoveryProfile(admin: ReturnType<typeof createClient>, identifier: string) {
  const value = identifier.trim().toLowerCase();
  if (!value || value.length > 254) return null;
  let query = admin.from("profiles").select("id, username, contact_email, contact_email_verified");
  query = value.includes("@") ? query.eq("contact_email", value).eq("contact_email_verified", true) : query.eq("username", value);
  const { data } = await query.maybeSingle();
  return data;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const secrets = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const secretKey = secrets.default;
    if (!secretKey) throw new Error("Server authentication is not configured.");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { "Cache-Control": "no-store" } },
    });
    const body = await req.json();
    const action = String(body.action || "");
    const password = String(body.password || "");

    // Protect public login and account-recovery endpoints from automated guessing.
    if (["username_login", "get_security_questions", "verify_security_questions", "reset_password_with_questions"].includes(action)) {
      const identifier = String(body.username || body.identifier || "");
      const limit = await enforceRateLimit(admin, action, identifier);
      if (limit.unavailable) return reply({ error: "The account service is temporarily unavailable. Please try again." }, 503);
      if (!limit.allowed) {
        return new Response(JSON.stringify({ error: "Too many attempts. Please wait before trying again." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": String(Math.max(1, limit.retryAfter)) },
        });
      }
    }

    // Supabase Auth needs an email or phone identity. Username-only accounts use a
    // non-routable internal address, auto-confirmed server-side; it is never shown.
    if (action === "create_account") {
      const displayName = String(body.displayName || "").trim().slice(0, 60);
      const contactEmail = String(body.contactEmail || "").trim().toLowerCase();
      if (displayName.length < 2) return reply({ error: "Enter your name to create an account." }, 400);
      if (password.length < 8 || password.length > 128) return reply({ error: "Use a password with at least 8 characters." }, 400);
      if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
        return reply({ error: "Enter a valid email address or leave it blank." }, 400);
      }
      // The name students enter is also accepted at sign-in, so it must be unique
      // regardless of letter casing. The database index closes signup race conditions.
      const namePattern = displayName.replace(/[\\%_]/g, (character) => "\\" + character);
      const { data: existingName, error: nameCheckError } = await admin.from("profiles")
        .select("id").ilike("display_name", namePattern).limit(1).maybeSingle();
      if (nameCheckError) return reply({ error: "We could not check that username. Please try again." }, 503);
      if (existingName) return reply({ error: "That username already exists. Please choose a different name." }, 409);
      const username = await availableUsername(admin, displayName);
      const authEmail = username + "@accounts.assessment-studio.invalid";
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email: authEmail, password, email_confirm: true,
        user_metadata: { display_name: displayName, username, contact_email: contactEmail || null, synthetic_login: true },
      });
      if (createError || !created.user) return reply({ error: "Your account could not be created. Please try again." }, 400);
      const { error: profileError } = await admin.from("profiles").insert({
        id: created.user.id, username, display_name: displayName, contact_email: contactEmail || null,
      });
      if (profileError) {
        await admin.auth.admin.deleteUser(created.user.id);
        if (profileError.code === "23505" || /profiles_display_name_ci_unique/i.test(profileError.message || "")) {
          return reply({ error: "That username already exists. Please choose a different name." }, 409);
        }
        return reply({ error: "Your account profile could not be created. Please try again." }, 500);
      }
      const { data: signedIn, error: signInError } = await admin.auth.signInWithPassword({ email: authEmail, password });
      if (signInError || !signedIn.session) {
        await admin.auth.admin.deleteUser(created.user.id);
        return reply({ error: "Your account was created but could not be signed in. Please try signing in." }, 500);
      }
      return reply({
        user: { id: created.user.id, displayName, username, contactEmail: contactEmail || null },
        session: signedIn.session,
      });
    }


    if (action === "get_security_questions") {
      const profile = await recoveryProfile(admin, String(body.identifier || ""));
      if (!profile) return reply({ error: "We could not find an account with recovery questions configured." }, 404);
      const { data: questions } = await admin.from("account_recovery_questions").select("question_one, question_two").eq("user_id", profile.id).maybeSingle();
      if (!questions) return reply({ error: "This account has not configured security questions. Use its verified recovery email if available." }, 404);
      return reply({ questionOne: questions.question_one, questionTwo: questions.question_two });
    }

    if (action === "verify_security_questions") {
      const identifier = String(body.identifier || "");
      const profile = await recoveryProfile(admin, identifier);
      if (!profile) return reply({ error: "The recovery details could not be verified." }, 401);
      const { data: record } = await admin.from("account_recovery_questions").select("*").eq("user_id", profile.id).maybeSingle();
      if (!record) return reply({ error: "The recovery details could not be verified." }, 401);
      if (record.locked_until && new Date(record.locked_until).getTime() > Date.now()) {
        return reply({ error: "Recovery is temporarily locked after too many attempts. Try again later." }, 429);
      }
      const [hash1, hash2] = await Promise.all([
        answerHash(String(body.answerOne || ""), record.answer_one_salt),
        answerHash(String(body.answerTwo || ""), record.answer_two_salt),
      ]);
      if (!safeEqual(hash1, record.answer_one_hash) || !safeEqual(hash2, record.answer_two_hash)) {
        const { data: lockState, error: lockError } = await admin.rpc("record_recovery_failure", { p_user_id: profile.id }).maybeSingle();
        if (lockError || !lockState) return reply({ error: "Recovery is temporarily unavailable. Please try again." }, 503);
        const locked = !!lockState.locked_until && new Date(lockState.locked_until).getTime() > Date.now();
        return reply({ error: locked ? "Too many incorrect answers. Recovery is locked for 30 minutes." : "Those answers do not match. Check them and try again." }, locked ? 429 : 401);
      }
      const token = randomHex(32);
      await admin.from("account_recovery_questions").update({
        failed_attempts: 0, locked_until: null, reset_token_hash: await sha256Hex(token),
        reset_token_expires: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      }).eq("user_id", profile.id);
      return reply({ success: true, recoveryToken: token });
    }

    if (action === "reset_password_with_questions") {
      const profile = await recoveryProfile(admin, String(body.identifier || ""));
      const token = String(body.recoveryToken || "");
      const newPassword = String(body.password || "");
      if (!profile || token.length !== 64 || newPassword.length < 8 || newPassword.length > 128) {
        return reply({ error: "The recovery session is invalid or has expired. Start recovery again." }, 400);
      }
      const tokenHash = await sha256Hex(token);
      // Consume the short-lived recovery token atomically before changing the password.
      // A concurrent replay can no longer pass the same token check.
      const { data: consumed, error: consumeError } = await admin.from("account_recovery_questions")
        .update({ reset_token_hash: null, reset_token_expires: null, failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString() })
        .eq("user_id", profile.id).eq("reset_token_hash", tokenHash).gt("reset_token_expires", new Date().toISOString())
        .select("user_id").maybeSingle();
      if (consumeError || !consumed) return reply({ error: "The recovery session is invalid or has expired. Start recovery again." }, 400);
      const { error } = await admin.auth.admin.updateUserById(profile.id, { password: newPassword });
      if (error) return reply({ error: "The password could not be updated. Start recovery again." }, 400);
      return reply({ success: true });
    }

    // Resolve username, optional contact email, or a legacy real Auth email. Auth
    // verifies the password; this endpoint never creates an account during login.
    if (action === "username_login") {
      const identifier = String(body.username || body.identifier || "").trim().toLowerCase();
      if (!identifier || identifier.length > 254 || password.length < 1) {
        return reply({ error: "Those sign-in details could not be verified." }, 401);
      }
      let profile: { id: string; display_name: string | null; username: string | null; contact_email: string | null } | null = null;
      if (identifier.includes("@")) {
        const { data } = await admin.from("profiles")
          .select("id, display_name, username, contact_email").eq("contact_email", identifier).eq("contact_email_verified", true).maybeSingle();
        profile = data;
      } else {
        if (/^[a-z0-9][a-z0-9._-]{2,23}$/.test(identifier)) {
          const { data } = await admin.from("profiles")
            .select("id, display_name, username, contact_email").eq("username", identifier).maybeSingle();
          profile = data;
        }
        if (!profile) {
          const escapedName = identifier.replace(/[\\%_]/g, (character) => "\\" + character);
          const { data: matches, error: nameError } = await admin.from("profiles")
            .select("id, display_name, username, contact_email")
            .ilike("display_name", escapedName).limit(2);
          if (nameError) return reply({ error: "Those sign-in details could not be verified." }, 401);
          if (matches?.length > 1) return reply({ error: "More than one account uses that name. Use the username shown in your account or your verified email." }, 409);
          if (matches?.length === 1) profile = matches[0];
        }
      }
      if (profile) {
        const { data: account, error: accountError } = await admin.auth.admin.getUserById(profile.id);
        const authEmail = account?.user?.email;
        if (accountError || !authEmail) return reply({ error: "Those sign-in details could not be verified." }, 401);
        const { data: signedIn, error: signInError } = await admin.auth.signInWithPassword({ email: authEmail, password });
        if (signInError || !signedIn.session || !signedIn.user) {
          return reply({ error: "Those sign-in details could not be verified." }, 401);
        }
        return reply({
          user: { id: signedIn.user.id, displayName: profile.display_name || "Student", username: profile.username, contactEmail: profile.contact_email },
          session: signedIn.session,
        });
      }
      // Backward compatibility for existing accounts with real Auth email addresses.
      if (identifier.includes("@")) {
        const { data: signedIn, error: signInError } = await admin.auth.signInWithPassword({ email: identifier, password });
        if (!signInError && signedIn.session && signedIn.user) {
          return reply({ user: { id: signedIn.user.id, displayName: signedIn.user.user_metadata?.display_name || "Student" }, session: signedIn.session });
        }
      }
      return reply({ error: "Those sign-in details could not be verified." }, 401);
    }

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Sign in is required." }, 401);
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Your session has expired. Sign in again." }, 401);



    if (action === "verify_current_password") {
      const currentPassword = String(body.password || "");
      const authEmail = String(authData.user.email || "");
      if (!currentPassword || !authEmail) return reply({ error: "Enter your current password to continue." }, 400);
      const { error } = await admin.auth.signInWithPassword({ email: authEmail, password: currentPassword });
      if (error) return reply({ error: "Your current password could not be verified." }, 401);
      return reply({ success: true });
    }

    if (action === "get_recovery_settings") {
      const { data: profile } = await admin.from("profiles").select("username, contact_email, contact_email_verified, pending_contact_email").eq("id", authData.user.id).maybeSingle();
      const { data: questions } = await admin.from("account_recovery_questions").select("question_one, question_two").eq("user_id", authData.user.id).maybeSingle();
      return reply({
        username: profile?.username || authData.user.user_metadata?.username || null,
        contactEmail: profile?.contact_email || null,
        emailVerified: !!profile?.contact_email_verified,
        pendingEmail: profile?.pending_contact_email || null,
        questionsConfigured: !!questions,
        questionOne: questions?.question_one || null,
        questionTwo: questions?.question_two || null,
      });
    }

    if (action === "set_pending_contact_email") {
      const email = String(body.email || "").trim().toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) === false) return reply({ error: "Enter a valid email address." }, 400);
      const { error } = await admin.from("profiles").update({ pending_contact_email: email }).eq("id", authData.user.id);
      if (error) return reply({ error: "Could not save the pending email address." }, 400);
      return reply({ success: true });
    }

    if (action === "remove_recovery_email") {
      const removalPassword = String(body.password || "");
      const { error: passwordError } = await admin.auth.signInWithPassword({ email: String(authData.user.email || ""), password: removalPassword });
      if (!removalPassword || passwordError) return reply({ error: "Your current password could not be verified." }, 401);
      const { data: profileForRemoval } = await admin.from("profiles").select("username").eq("id", authData.user.id).maybeSingle();
      const username = String(profileForRemoval?.username || authData.user.user_metadata?.username || "");
      if (!username) return reply({ error: "Your username could not be confirmed." }, 400);
      const syntheticEmail = username + "@accounts.assessment-studio.invalid";
      const { error: authUpdateError } = await admin.auth.admin.updateUserById(authData.user.id, {
        email: syntheticEmail, email_confirm: true,
        user_metadata: { ...authData.user.user_metadata, contact_email: null },
      });
      if (authUpdateError) return reply({ error: "Could not remove the recovery email. Please try again." }, 400);
      const { error } = await admin.from("profiles").update({
        contact_email: null, contact_email_verified: false, pending_contact_email: null,
      }).eq("id", authData.user.id);
      if (error) return reply({ error: "The email was detached, but its profile record could not be updated. Contact support." }, 500);
      return reply({ success: true });
    }

    if (action === "set_security_questions") {
      const currentPassword = String(body.currentPassword || "");
      const { error: verifyError } = await admin.auth.signInWithPassword({ email: String(authData.user.email || ""), password: currentPassword });
      if (!currentPassword || verifyError) return reply({ error: "Your current password could not be verified." }, 401);
      const q1 = String(body.questionOne || "").trim().slice(0, 140);
      const q2 = String(body.questionTwo || "").trim().slice(0, 140);
      const a1 = String(body.answerOne || "").trim();
      const a2 = String(body.answerTwo || "").trim();
      if (q1.length < 8 || q2.length < 8 || q1.toLowerCase() === q2.toLowerCase()) return reply({ error: "Choose two different recovery questions." }, 400);
      if (a1.length < 3 || a2.length < 3 || a1.length > 100 || a2.length > 100) return reply({ error: "Each answer must be between 3 and 100 characters." }, 400);
      const salt1 = randomHex(16), salt2 = randomHex(16);
      const hash1 = await answerHash(a1, salt1), hash2 = await answerHash(a2, salt2);
      const { error } = await admin.from("account_recovery_questions").upsert({
        user_id: authData.user.id, question_one: q1, answer_one_salt: salt1, answer_one_hash: hash1,
        question_two: q2, answer_two_salt: salt2, answer_two_hash: hash2,
        failed_attempts: 0, locked_until: null, reset_token_hash: null, reset_token_expires: null, updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (error) return reply({ error: "Your recovery questions could not be saved." }, 400);
      return reply({ success: true });
    }

    if (action === "sync_profile") {
      const displayName = String(authData.user.user_metadata?.display_name || body.displayName || "Student").trim().slice(0, 60);
      const { data: existingProfile, error: existingError } = await admin
        .from("profiles").select("username, contact_email, contact_email_verified, pending_contact_email").eq("id", authData.user.id).maybeSingle();
      if (existingError) return reply({ error: "Your profile could not be loaded." }, 500);
      const username = existingProfile?.username || authData.user.user_metadata?.username || await availableUsername(admin, displayName);
      let contactEmail = existingProfile?.contact_email ?? authData.user.user_metadata?.contact_email ?? null;
      let contactEmailVerified = !!existingProfile?.contact_email_verified;
      let pendingContactEmail = existingProfile?.pending_contact_email ?? null;
      const authEmail = String(authData.user.email || "");
      if (pendingContactEmail && authEmail.toLowerCase() === pendingContactEmail.toLowerCase()) {
        contactEmail = authEmail; contactEmailVerified = true; pendingContactEmail = null;
      } else if (!authEmail.endsWith("@accounts.assessment-studio.invalid") && !pendingContactEmail) {
        contactEmail = authEmail; contactEmailVerified = true;
      }
      const { error } = await admin.from("profiles").upsert(
        { id: authData.user.id, username, display_name: displayName, contact_email: contactEmail, contact_email_verified: contactEmailVerified, pending_contact_email: pendingContactEmail },
        { onConflict: "id" },
      );
      if (error) return reply({ error: "Your account is signed in, but the profile could not be saved." }, 500);
      return reply({ user: { id: authData.user.id, displayName, username, contactEmail, contactEmailVerified } });
    }

    if (action === "update_contact_email") return reply({ error: "Use the verified recovery email option in Settings." }, 400);

    if (action === "change_password") {
      const currentPassword = String(body.currentPassword || "");
      if (!currentPassword || password.length < 8 || password.length > 128) return reply({ error: "Enter your current password and a new password of at least 8 characters." }, 400);
      const { error: verifyError } = await admin.auth.signInWithPassword({ email: String(authData.user.email || ""), password: currentPassword });
      if (verifyError) return reply({ error: "Your current password could not be verified." }, 401);
      const { error } = await admin.auth.admin.updateUserById(authData.user.id, { password });
      if (error) return reply({ error: "Could not update the password." }, 400);
      return reply({ success: true });
    }

    if (action === "delete_account") {
      if (body.confirm !== "DELETE") return reply({ error: "Account deletion confirmation is required." }, 400);
      const { error } = await admin.auth.admin.deleteUser(authData.user.id);
      if (error) return reply({ error: "Could not delete the account." }, 400);
      return reply({ success: true });
    }
    return reply({ error: "Unknown account action." }, 400);
  } catch (_error) {
    return reply({ error: "The account service is temporarily unavailable." }, 500);
  }
});
