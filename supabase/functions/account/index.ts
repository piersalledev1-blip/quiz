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
function legacyEmail(username: string) {
  return username + "@accounts.assessmentstudio.invalid";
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

    // Compatibility only: this signs in accounts created before email registration existed.
    // It does not create username-only accounts.
    if (action === "legacy_login") {
      const username = String(body.username || "").trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9._-]{2,23}$/.test(username) || !password) {
        return reply({ error: "Enter the username and password from your older account." }, 400);
      }
      const { data, error } = await admin.auth.signInWithPassword({ email: legacyEmail(username), password });
      if (error || !data.session || !data.user) return reply({ error: "Those older account details could not be verified." }, 401);
      const { data: profile } = await admin.from("profiles").select("display_name").eq("id", data.user.id).maybeSingle();
      return reply({ user: { id: data.user.id, email: data.user.email, displayName: profile?.display_name || username }, session: data.session });
    }

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "");
    if (!token) return reply({ error: "Sign in is required." }, 401);
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Your session has expired. Sign in again." }, 401);

    if (action === "sync_profile") {
      const displayName = String(body.displayName || authData.user.user_metadata?.display_name || authData.user.email || "Student").trim().slice(0, 60);
      const { error } = await admin.from("profiles").upsert(
        { id: authData.user.id, display_name: displayName },
        { onConflict: "id" },
      );
      if (error) return reply({ error: "Your account is signed in, but the profile could not be saved." }, 500);
      return reply({ user: { id: authData.user.id, email: authData.user.email, displayName } });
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