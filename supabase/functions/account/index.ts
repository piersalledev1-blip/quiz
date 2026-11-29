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
          .select("id, display_name, username, contact_email").eq("contact_email", identifier).maybeSingle();
        profile = data;
      } else if (/^[a-z0-9][a-z0-9._-]{2,23}$/.test(identifier)) {
        const { data } = await admin.from("profiles")
          .select("id, display_name, username, contact_email").eq("username", identifier).maybeSingle();
        profile = data;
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

    if (action === "sync_profile") {
      const displayName = String(authData.user.user_metadata?.display_name || body.displayName || "Student").trim().slice(0, 60);
      const { data: existingProfile, error: existingError } = await admin
        .from("profiles").select("username, contact_email").eq("id", authData.user.id).maybeSingle();
      if (existingError) return reply({ error: "Your profile could not be loaded." }, 500);
      const username = existingProfile?.username || authData.user.user_metadata?.username || await availableUsername(admin, displayName);
      const contactEmail = existingProfile?.contact_email ?? authData.user.user_metadata?.contact_email ?? null;
      const { error } = await admin.from("profiles").upsert(
        { id: authData.user.id, username, display_name: displayName, contact_email: contactEmail },
        { onConflict: "id" },
      );
      if (error) return reply({ error: "Your account is signed in, but the profile could not be saved." }, 500);
      return reply({ user: { id: authData.user.id, displayName, username, contactEmail } });
    }

    if (action === "update_contact_email") {
      const contactEmail = String(body.contactEmail || "").trim().toLowerCase();
      if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
        return reply({ error: "Enter a valid email address or leave it blank." }, 400);
      }
      const { error } = await admin.from("profiles").update({ contact_email: contactEmail || null }).eq("id", authData.user.id);
      if (error) return reply({ error: "Your contact email could not be updated." }, 400);
      await admin.auth.admin.updateUserById(authData.user.id, {
        user_metadata: { ...authData.user.user_metadata, contact_email: contactEmail || null },
      });
      return reply({ success: true, contactEmail: contactEmail || null });
    }

    if (action === "change_password") {
      if (password.length < 8 || password.length > 128) return reply({ error: "Your new password must be at least 8 characters." }, 400);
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
