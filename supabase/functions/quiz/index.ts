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
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function secureShuffle<T>(items: T[]): T[] {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function makeCode() {
  const output: string[] = [];
  const limit = 256 - (256 % alphabet.length);
  while (output.length < 8) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    for (const byte of bytes) {
      if (byte >= limit) continue;
      output.push(alphabet[byte % alphabet.length]);
      if (output.length === 8) break;
    }
  }
  return output.join("");
}
function validQuestions(input: unknown): input is Record<string, unknown>[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 500) return false;
  return input.every((raw) => {
    if (!raw || typeof raw !== "object") return false;
    const q = raw as Record<string, unknown>;
    if (typeof q.question !== "string" || !q.question.trim()) return false;
    const type = String(q.type || "").toLowerCase();
    if (type === "obj") {
      const opts = q.options;
      if (!opts || typeof opts !== "object" || Array.isArray(opts) || Object.keys(opts).length < 2) return false;
      const answer = String(q.answer || "").trim().toUpperCase();
      return Object.keys(opts).includes(answer) && Object.values(opts).every((v) => typeof v === "string");
    }
    if (type === "truefalse") return ["true", "false"].includes(String(q.answer).toLowerCase());
    if (type === "theory") return typeof q.answer === "string" && q.answer.trim().length > 0;
    return false;
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const secrets = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const secretKey = secrets.default;
    if (!secretKey) throw new Error("Server database access is not configured.");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, secretKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const body = await req.json();
    const action = String(body.action || "");
    if (action === "health_ping") {
      const { error } = await admin.from("profiles").select("id").limit(1);
      if (error) return reply({ error: "Database health check failed." }, 503);
      return reply({ ok: true });
    }
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Sign in to continue." }, 401);
    const { data: auth, error: authError } = await admin.auth.getUser(token);
    if (authError || !auth.user) return reply({ error: "Your session has expired. Sign in again." }, 401);
    const userId = auth.user.id;

    if (action === "create_quiz") {
      const title = String(body.title || "").trim().slice(0, 140);
      const course = String(body.course || "").trim().slice(0, 120) || null;
      const rawTags = body.tags == null ? [] : body.tags;
      if (!Array.isArray(rawTags) || rawTags.length > 10 || rawTags.some((tag: any) => typeof tag !== "string" || !tag.trim() || tag.trim().length > 30)) {
        return reply({ error: "Use up to 10 short text tags, each 30 characters or fewer." }, 400);
      }
      const tags = [...new Set(rawTags.map((tag: string) => tag.trim()))];
      const questions = body.questions;
      if (!title || !validQuestions(questions)) return reply({ error: "The quiz title or question data is invalid. Check each question, answer and option." }, 400);
      const objectiveCount = questions.filter((q: any) => String(q.type).toLowerCase() !== "theory").length;
      const theoryCount = questions.length - objectiveCount;
      const objectiveMinutes = objectiveCount ? Math.floor(Number(body.objectiveTimeLimitMinutes ?? body.timeLimitMinutes ?? 0)) : 0;
      const theoryMinutes = theoryCount ? Math.floor(Number(body.theoryTimeLimitMinutes ?? (objectiveCount ? 0 : body.timeLimitMinutes) ?? 0)) : 0;
      if ((objectiveCount && (!Number.isInteger(objectiveMinutes) || objectiveMinutes < 1)) ||
          (theoryCount && (!Number.isInteger(theoryMinutes) || theoryMinutes < 1))) {
        return reply({ error: "Set a time limit of at least 1 minute for each section in this quiz." }, 400);
      }
      const totalMinutes = objectiveMinutes + theoryMinutes;
      if (totalMinutes < 1 || totalMinutes > 1440) return reply({ error: "The combined time limit cannot exceed 1,440 minutes." }, 400);
      const objectiveSeconds = objectiveMinutes * 60;
      const theorySeconds = theoryMinutes * 60;
      const totalSeconds = objectiveSeconds + theorySeconds;
      const firstSection = objectiveCount ? "objective" : "theory";

      let source: any = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        const code = makeCode();
        const { data, error } = await admin.from("quizzes").insert({
          owner_id: userId, title, course, tags, questions, time_limit_seconds: totalSeconds,
          objective_time_limit_seconds: objectiveSeconds, theory_time_limit_seconds: theorySeconds,
          share_code: code, sharing_enabled: true,
        }).select("id,share_code").single();
        if (!error) { source = data; break; }
        if (error.code !== "23505") return reply({ error: "Could not save this quiz. Please try again." }, 500);
      }
      if (!source) return reply({ error: "Could not generate a unique sharing code. Try again." }, 500);

      const { data: copy, error: copyError } = await admin.from("user_quizzes").insert({
        user_id: userId, source_quiz_id: source.id, title, course, tags, questions,
        time_limit_seconds: totalSeconds, remaining_seconds: objectiveSeconds || theorySeconds,
        objective_time_limit_seconds: objectiveSeconds, theory_time_limit_seconds: theorySeconds,
        remaining_objective_seconds: objectiveSeconds, remaining_theory_seconds: theorySeconds,
        current_section: firstSection,
      }).select("*").single();
      if (copyError) {
        await admin.from("quizzes").delete().eq("id", source.id).eq("owner_id", userId);
        return reply({ error: "The quiz was not fully saved. Please try again." }, 500);
      }
      return reply({ quiz: copy, shareCode: source.share_code }, 201);
    }

    if (action === "import_code") {
      const code = String(body.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!/^[A-HJ-NP-Z2-9]{6,8}$/.test(code)) return reply({ error: "Enter a valid 6–8 character quiz code." }, 400);
      const { data: source, error } = await admin.from("quizzes").select("id,title,course,tags,questions,time_limit_seconds,objective_time_limit_seconds,theory_time_limit_seconds,owner_id").eq("share_code", code).eq("sharing_enabled", true).maybeSingle();
      if (error || !source) return reply({ error: "That code is invalid or sharing has been turned off." }, 404);
      if (source.owner_id === userId) return reply({ error: "This quiz is already in your dashboard." }, 409);
      const { data: existing } = await admin.from("user_quizzes").select("id").eq("user_id", userId).eq("source_quiz_id", source.id).maybeSingle();
      if (existing) return reply({ error: "You already added this quiz." }, 409);
      const { data: copy, error: copyError } = await admin.from("user_quizzes").insert({
        user_id: userId, source_quiz_id: source.id, title: source.title, course: source.course, tags: source.tags || [],
        questions: source.questions, time_limit_seconds: source.time_limit_seconds,
        objective_time_limit_seconds: source.objective_time_limit_seconds,
        theory_time_limit_seconds: source.theory_time_limit_seconds,
        remaining_seconds: source.objective_time_limit_seconds || source.theory_time_limit_seconds,
        remaining_objective_seconds: source.objective_time_limit_seconds,
        remaining_theory_seconds: source.theory_time_limit_seconds,
        current_section: source.objective_time_limit_seconds > 0 ? "objective" : "theory",
      }).select("*").single();
      if (copyError) {
        if (copyError.code === "23505") return reply({ error: "You already added this quiz." }, 409);
        return reply({ error: "Could not add this quiz. Please try again." }, 500);
      }
      return reply({ quiz: copy }, 201);
    }

    if (action === "list_quizzes") {
      const { data, error } = await admin.from("user_quizzes").select("*").eq("user_id", userId).order("created_at", { ascending: false });
      if (error) return reply({ error: "Could not load your quizzes." }, 500);
      return reply({ quizzes: data || [] });
    }

    if (action === "save_progress") {
      const quizId = String(body.quizId || "");
      const currentQuestion = Math.max(0, Math.floor(Number(body.currentQuestion) || 0));
      const remaining = Math.max(0, Math.floor(Number(body.remainingSeconds) || 0));
      const currentSection = body.currentSection === "theory" ? "theory" : "objective";
      const answers = body.answers && typeof body.answers === "object" && !Array.isArray(body.answers) ? body.answers : null;
      if (!quizId || !answers) return reply({ error: "Progress data is invalid." }, 400);
      const { data: ownedQuiz, error: ownedError } = await admin.from("user_quizzes")
        .select("id,time_limit_seconds,questions,objective_time_limit_seconds,theory_time_limit_seconds,remaining_objective_seconds,remaining_theory_seconds")
        .eq("id", quizId).eq("user_id", userId).maybeSingle();
      if (ownedError || !ownedQuiz) return reply({ error: "Quiz not found." }, 404);
      const objectiveRemaining = Math.max(0, Math.floor(Number(body.remainingObjectiveSeconds ?? (currentSection === "objective" ? remaining : ownedQuiz.remaining_objective_seconds)) || 0));
      const theoryRemaining = Math.max(0, Math.floor(Number(body.remainingTheorySeconds ?? (currentSection === "theory" ? remaining : ownedQuiz.remaining_theory_seconds)) || 0));
      const sectionLimit = currentSection === "objective" ? ownedQuiz.objective_time_limit_seconds : ownedQuiz.theory_time_limit_seconds;
      if (currentQuestion >= ownedQuiz.questions.length || remaining > sectionLimit ||
          objectiveRemaining > ownedQuiz.objective_time_limit_seconds || theoryRemaining > ownedQuiz.theory_time_limit_seconds ||
          (currentSection === "objective" && ownedQuiz.objective_time_limit_seconds === 0) ||
          (currentSection === "theory" && ownedQuiz.theory_time_limit_seconds === 0)) {
        return reply({ error: "Progress values are outside the quiz limits." }, 400);
      }
      const { data, error } = await admin.from("user_quizzes").update({
        answers, current_question: currentQuestion, current_section: currentSection,
        remaining_seconds: remaining, remaining_objective_seconds: objectiveRemaining,
        remaining_theory_seconds: theoryRemaining, status: "in_progress",
        started_at: body.startedAt || new Date().toISOString(),
      }).eq("id", quizId).eq("user_id", userId).select("id").maybeSingle();
      if (error || !data) return reply({ error: "Could not save progress." }, 500);
      return reply({ success: true });
    }

    if (action === "complete_quiz") {
      const quizId = String(body.quizId || "");
      const { data: quiz, error: getError } = await admin.from("user_quizzes").select("*").eq("id", quizId).eq("user_id", userId).single();
      if (getError || !quiz) return reply({ error: "Quiz not found." }, 404);
      const answers = body.answers && typeof body.answers === "object" ? body.answers : quiz.answers;
      const remainingObjective = Math.min(quiz.objective_time_limit_seconds, Math.max(0, Math.floor(Number(body.remainingObjectiveSeconds ?? quiz.remaining_objective_seconds) || 0)));
      const remainingTheory = Math.min(quiz.theory_time_limit_seconds, Math.max(0, Math.floor(Number(body.remainingTheorySeconds ?? quiz.remaining_theory_seconds) || 0)));
      let score = 0, graded = 0;
      for (const q of quiz.questions as Record<string, any>[]) {
        const type = String(q.type || "").toLowerCase();
        if (type === "theory") continue;
        graded++;
        const given = answers[String(q.number)] ?? answers[q.number] ?? answers[q.id];
        const correct = type === "obj" ? String(given || "").trim().toUpperCase() === String(q.answer).trim().toUpperCase()
          : type === "truefalse" && String(given).toLowerCase() === String(q.answer).toLowerCase();
        if (correct) score++;
      }
      const percent = graded ? Math.round((score / graded) * 10000) / 100 : null;
      const { data: latest } = await admin.from("quiz_attempts").select("attempt_number").eq("user_quiz_id", quizId).order("attempt_number", { ascending: false }).limit(1).maybeSingle();
      const attemptNumber = (latest?.attempt_number || 0) + 1;
      const { error: attemptError } = await admin.from("quiz_attempts").insert({
        user_quiz_id: quizId, user_id: userId, attempt_number: attemptNumber, questions_snapshot: quiz.questions,
        answers, score: graded ? score : null, graded_count: graded || null, percentage: percent,
        started_at: quiz.started_at, duration_seconds: Math.max(0, quiz.time_limit_seconds - remainingObjective - remainingTheory),
      });
      if (attemptError) return reply({ error: "Could not save the completed attempt." }, 500);
      const { error: updateError } = await admin.from("user_quizzes").update({
        answers, score: graded ? score : null, graded_count: graded || null, percentage: percent,
        status: "completed", completed_at: new Date().toISOString(), remaining_seconds: 0,
        remaining_objective_seconds: 0, remaining_theory_seconds: 0,
      }).eq("id", quizId).eq("user_id", userId);
      if (updateError) return reply({ error: "Your score was saved, but the quiz status could not be updated." }, 500);
      return reply({ score, gradedCount: graded, percentage: percent });
    }

    if (action === "reset_quiz") {
      const quizId = String(body.quizId || "");
      const { data: existing, error: findError } = await admin.from("user_quizzes")
        .select("time_limit_seconds,objective_time_limit_seconds,theory_time_limit_seconds,questions")
        .eq("id", quizId).eq("user_id", userId).maybeSingle();
      if (findError || !existing) return reply({ error: "Quiz not found." }, 404);
      const objective = secureShuffle((existing.questions as Record<string, any>[]).filter((q) => String(q.type).toLowerCase() !== "theory"))
        .map((q) => {
          const item = { ...q };
          if (String(item.type).toLowerCase() === "obj" && item.options && typeof item.options === "object") {
            const optionKeys = Object.keys(item.options);
            const entries = secureShuffle(optionKeys.map((key) => ({ value: item.options[key], correct: key === item.answer })));
            const options: Record<string, string> = {};
            entries.forEach((entry, index) => { const key = optionKeys[index]; options[key] = String(entry.value); if (entry.correct) item.answer = key; });
            item.options = options;
          }
          return item;
        });
      const theory = secureShuffle((existing.questions as Record<string, any>[]).filter((q) => String(q.type).toLowerCase() === "theory"));
      const questions = objective.concat(theory).map((q, index) => ({ ...q, number: index + 1 }));
      const firstSection = existing.objective_time_limit_seconds > 0 ? "objective" : "theory";
      const firstRemaining = existing.objective_time_limit_seconds || existing.theory_time_limit_seconds;
      const { error } = await admin.from("user_quizzes").update({
        questions, status: "not_started", answers: {}, current_question: 0, current_section: firstSection,
        remaining_seconds: firstRemaining, remaining_objective_seconds: existing.objective_time_limit_seconds,
        remaining_theory_seconds: existing.theory_time_limit_seconds,
        score: null, graded_count: null, percentage: null, started_at: null, completed_at: null,
      }).eq("id", quizId).eq("user_id", userId);
      if (error) return reply({ error: "Could not reset this quiz." }, 400);
      return reply({ success: true });
    }

    if (action === "delete_quiz") {
      const quizId = String(body.quizId || "");
      const { data: owned, error: findError } = await admin.from("user_quizzes").select("source_quiz_id").eq("id", quizId).eq("user_id", userId).maybeSingle();
      if (findError || !owned) return reply({ error: "Quiz not found." }, 404);
      const { error } = await admin.from("user_quizzes").delete().eq("id", quizId).eq("user_id", userId);
      if (error) return reply({ error: "Could not delete this quiz." }, 400);
      if (owned.source_quiz_id) {
        await admin.from("quizzes").delete().eq("id", owned.source_quiz_id).eq("owner_id", userId);
      }
      return reply({ success: true });
    }

    if (action === "list_attempts") {
      const quizId = String(body.quizId || "");
      const { data, error } = await admin.from("quiz_attempts").select("*").eq("user_quiz_id", quizId).eq("user_id", userId).order("attempt_number", { ascending: false });
      if (error) return reply({ error: "Could not load attempt history." }, 500);
      return reply({ attempts: data || [] });
    }

    if (action === "toggle_sharing") {
      const enabled = !!body.enabled;
      const { data, error } = await admin.from("quizzes").update({ sharing_enabled: enabled }).eq("id", String(body.sourceQuizId || "")).eq("owner_id", userId).select("share_code,sharing_enabled").maybeSingle();
      if (error || !data) return reply({ error: "Could not update sharing for this quiz." }, 400);
      return reply({ shareCode: data.share_code, sharingEnabled: data.sharing_enabled });
    }

    if (action === "delete_source_quiz") {
      const { error } = await admin.from("quizzes").delete().eq("id", String(body.sourceQuizId || "")).eq("owner_id", userId);
      if (error) return reply({ error: "Could not delete the original quiz." }, 400);
      return reply({ success: true });
    }

    if (action === "clear_data") {
      if (body.confirm !== "CLEAR") return reply({ error: "Confirmation is required." }, 400);
      const { error: copyError } = await admin.from("user_quizzes").delete().eq("user_id", userId);
      if (copyError) return reply({ error: "Could not clear your quiz data." }, 500);
      const { error: sourceError } = await admin.from("quizzes").delete().eq("owner_id", userId);
      if (sourceError) return reply({ error: "Your copies were cleared, but shared originals could not be removed." }, 500);
      return reply({ success: true });
    }

    if (action === "list_my_source_quizzes") {
      const { data, error } = await admin.from("quizzes").select("id,title,share_code,sharing_enabled,created_at").eq("owner_id", userId).order("created_at", { ascending: false });
      if (error) return reply({ error: "Could not load quizzes you have shared." }, 500);
      return reply({ quizzes: data || [] });
    }

    return reply({ error: "Unknown quiz action." }, 400);
  } catch (_error) {
    return reply({ error: "The quiz service is temporarily unavailable." }, 500);
  }
});