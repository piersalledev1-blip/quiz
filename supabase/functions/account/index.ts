import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
};

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function usernameEmail(username: string) {
  return username + "@accounts.assessmentstudio.invalid";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const secrets = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const secretKey = secrets.default;
    if (!secretKey) throw new Error("Server authentication is not configured.");
    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { "Cache-Control": "no-store" } },
    });

    const body = await req.json();
    const action = String(body.action || "");
    const username = String(body.username || "").trim().toLowerCase();
    const password = String(body.password || "");

    if (action === "signup") {
      const displayName = String(body.displayName || "").trim().slice(0, 60);
      if (!/^[a-z0-9][a-z0-9._-]{2,23}$/.test(username)) {
        return reply({ error: "Choose a username of 3–24 characters using letters, numbers, dots, underscores or hyphens." }, 400);
      }
      if (password.length < 8 || password.length > 128) {
        return reply({ error: "Your password must be at least 8 characters." }, 400);
      }

      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email: usernameEmail(username),
        password,
        email_confirm: true,
        user_metadata: { display_name: displayName },
      });
      if (createError || !created.user) {
        return reply({ error: "That username may already be in use, or the account could not be created." }, 409);
      }

      const { error: profileError } = await admin.from("profiles").insert({
        id: created.user.id,
        username,
        display_name: displayName || username,
      });
      if (profileError) {
        await admin.auth.admin.deleteUser(created.user.id);
        return reply({ error: profileError.code === "23505" ? "That username is already taken." : "Could not finish creating the account." }, 409);
      }

      const { data: signedIn, error: signInError } = await admin.auth.signInWithPassword({
        email: usernameEmail(username),
        password,
      });
      if (signInError || !signedIn.session) {
        await admin.auth.admin.deleteUser(created.user.id);
        return reply({ error: "Account created but sign-in failed. Please sign in." }, 500);
      }
      return reply({ user: { id: created.user.id, username, displayName: displayName || username }, session: signedIn.session }, 201);
    }

    if (action === "login") {
      if (!username || !password) return reply({ error: "Enter your username and password." }, 400);
      const { data, error } = await admin.auth.signInWithPassword({
        email: usernameEmail(username),
        password,
      });
      if (error || !data.session || !data.user) return reply({ error: "Incorrect username or password." }, 401);
      const { data: profile } = await admin.from("profiles").select("username,display_name").eq("id", data.user.id).maybeSingle();
      return reply({ user: { id: data.user.id, username: profile?.username || username, displayName: profile?.display_name || username }, session: data.session });
    }

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Sign in is required." }, 401);
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Your session has expired. Sign in again." }, 401);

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