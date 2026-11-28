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

    // Username login resolves an existing profile, then verifies credentials against Supabase Auth.
    // It never creates users and never returns the account email to the browser.
    if (action === "username_login") {
      const username = String(body.username || "").trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9._-]{2,23}$/.test(username) || password.length < 1) {
        return reply({ error: "Those username and password details could not be verified." }, 401);
      }
      const { data: profile, error: profileError } = await admin
        .from("profiles").select("id, display_name, username").eq("username", username).maybeSingle();
      if (profileError || !profile) {
        return reply({ error: "Those username and password details could not be verified." }, 401);
      }
      const { data: account, error: accountError } = await admin.auth.admin.getUserById(profile.id);
      const email = account?.user?.email;
      if (accountError || !email) {
        return reply({ error: "Those username and password details could not be verified." }, 401);
      }
      const { data: signedIn, error: signInError } = await admin.auth.signInWithPassword({ email, password });
      if (signInError || !signedIn.session || !signedIn.user) {
        return reply({ error: "Those username and password details could not be verified." }, 401);
      }
      return reply({
        user: { id: signedIn.user.id, displayName: profile.display_name || signedIn.user.user_metadata?.display_name || "Student", username: profile.username },
        session: signedIn.session,
      });
    }

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "");
    if (!token) return reply({ error: "Sign in is required." }, 401);
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Your session has expired. Sign in again." }, 401);

    if (action === "sync_profile") {
      const displayName = String(authData.user.user_metadata?.display_name || body.displayName || authData.user.email?.split("@")[0] || "Student").trim().slice(0, 60);
      const { data: existingProfile, error: existingError } = await admin
        .from("profiles").select("username").eq("id", authData.user.id).maybeSingle();
      if (existingError) return reply({ error: "Your profile could not be loaded." }, 500);
      let username = existingProfile?.username || "";
      if (!username) {
        const base = displayName.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 15) || "student";
        for (let attempt = 0; attempt < 12; attempt++) {
          const random = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
          const candidate = (base.slice(0, 17) + String(random).padStart(6, "0")).slice(0, 23);
          const { data: taken, error: lookupError } = await admin.from("profiles").select("id").eq("username", candidate).maybeSingle();
          if (lookupError) return reply({ error: "A username could not be assigned. Please try again." }, 500);
          if (!taken) { username = candidate; break; }
        }
      }
      if (!username) return reply({ error: "A username could not be assigned. Please try again." }, 500);
      const { error } = await admin.from("profiles").upsert(
        { id: authData.user.id, username, display_name: displayName },
        { onConflict: "id" },
      );
      if (error) return reply({ error: "Your account is signed in, but the profile could not be saved." }, 500);
      return reply({ user: { id: authData.user.id, email: authData.user.email, displayName, username } });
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