# Reusable Assessment Studio

A mobile-friendly assessment website with a static frontend and a Supabase backend for accounts, cloud-saved quizzes, progress, scores and sharing. No frontend build step is required.

The same interface can host any course. A **course pack** JSON file supplies the course name, branding and question banks. The name inside the uploaded file is what the site displays everywhere.

## Run locally

Open `index.html` in a modern browser, or serve this folder with any static web server:

```bash
cd "Reusable site"
python3 -m http.server 8080
```

Then visit `http://localhost:8080`.

## Deployment

The production site is published through GitHub Pages from the `main` branch:

https://piersalledev1-blip.github.io/quiz/

Push changes to `main`; GitHub Actions builds and publishes the Pages site. The project is static and does not require a frontend build step.

## What is included

- Dashboard, topic practice with immediate feedback, objective and written assessments, reports, and solutions.
- Objective tests: automatic marking, question navigator, countdown, centered submit on the final question / final minute, topic and difficulty filters, and the 25% / 15% / 30% / 30% mixed blueprint.
- Theory tests: sub-questions, indicative marks and marking guidance; optional JSON export for AI-assisted marking and report import with a review/publish step.
- **Courses page**: upload course packs, switch courses, export, delete, reset progress.
- **Cloud quiz library**: users can create quizzes from AI-generated JSON, upload a file or paste JSON, resume across devices, share by code, filter by course and optional tags, retake with shuffled question and option order, review answers and inspect attempt history with a score trend.
- **Supabase accounts**: sign-up requires a name and password; email is optional. A unique username is generated as the primary sign-in ID. Users can add and verify a recovery email in Settings, or configure two security questions for account recovery. Email sign-in and password-reset links are available only after the address is verified. Security-question recovery resets the password; it does not bypass password sign-in.
- **Cloud progress**: quiz copies, answers, separate objective/theory timer state, scores and attempt history are stored in Supabase. Mixed quizzes run the objective section first, pause at 10-question checkpoints, then use a separate theory countdown.
- **Backup**: export and import a course's progress as JSON.
- About page credits Piersalle and Godfred, explains the independent UCC-student project and provides a feedback link.\n- Light and dark appearance, optional activity sounds, reduced-motion support.
- Legacy course-pack practice and reports still use browser-local storage. The new AI-generated quiz library uses Supabase.

## Supabase backend

The project uses Supabase project `pmltlbgaazgfkhgxsaxu` in `eu-west-1`.

- `profiles`: display names and unique generated usernames linked to Supabase Auth users.
- `quizzes`: quiz originals and owner-controlled share codes.
- `user_quizzes`: independent copies, per-user answers, separate section timer state and scores.
- `quiz_attempts`: retained attempt history for retakes and review.
- Row Level Security is enabled on every public table. Browser roles have no direct table privileges; account and quiz access goes through authenticated Edge Functions.
- Edge Functions: `account` and `quiz`. They validate the bearer token server-side. The Supabase secret key is never included in frontend files.
- SQL migrations and Edge Function source are tracked under `supabase/`.

### Quiz JSON format

The Add Quiz screen provides AI instructions and accepts either a pasted JSON object or an uploaded JSON file. Each question uses `obj`, `truefalse` or `theory`. OBJ options are letter-keyed; true/false answers are lowercase strings; theory answers contain model answers. The site validates and orders objective questions before theory questions. The website asks for the objective and theory time limits separately; the JSON itself never controls timing.

### Deployment caching

The production host is GitHub Pages. `vercel.json` is retained for optional Vercel hosting only; it does not control GitHub Pages caching. GitHub Pages deployment status is reported by the Actions workflow.

## Course packs

Upload a JSON file from **Courses → Add a course pack**. Required shape:

```json
{
  "course": {
    "id": "phy101",
    "name": "PHY 101 Assessment Studio",
    "code": "PHY 101",
    "title": "Mechanics",
    "icon": "⚛",
    "description": "Optional description",
    "topics": ["Kinematics", "Dynamics"]
  },
  "objective": [
    {
      "id": "P1",
      "topic": "Kinematics",
      "difficulty": "Easy",
      "text": "A body moves 10 m in 2 s. What is its average speed?",
      "options": ["2 m/s", "5 m/s", "10 m/s", "20 m/s"],
      "answer": 1,
      "explanation": "10 ÷ 2 = 5 m/s."
    }
  ],
  "theory": [
    {
      "id": "T1",
      "topic": "Dynamics",
      "difficulty": "Intermediate",
      "prompt": "State Newton's three laws.",
      "parts": ["Law 1", "Law 2", "Law 3"],
      "marks": 6,
      "marking_guidance": "2 marks per law."
    }
  ]
}
```

Notes:

- `course.name` is required — it is the name the site displays.
- `course.id` must be unique. `mat101` is reserved for the built-in course.
- Difficulty values map automatically: Easy/Introductory → Easy, Medium/Intermediate → Medium, Hard/Advanced → Hard.
- Objective items need `text`, at least two `options`, and a zero-based `answer` index.
- Theory items need `prompt`; `parts`, `marks` and `marking_guidance` are optional but recommended.
- Either `objective` or `theory` may be empty, but not both.
- Uploaded packs are stored in this browser and can be exported again as backups.
- A minimal example is included as `example-course-pack.json`.

The built-in MAT 101 course uses the QA-reviewed bank: **106 objective** questions and **42 theory** prompts.

## Important notes

- This is a study aid. Questions and marking guidance are practice material, not official past papers or an official marking scheme.
- Account sign-in supports username or verified email plus password. Passwords are stored by Supabase Auth, not in browser storage. Recovery answers are stored as salted PBKDF2 hashes in a service-role-only table; failed answer attempts are rate-limited.
- Cloud quizzes and attempts are stored in Supabase and follow account-level access controls. Legacy course packs and the older study/report tools still store their data in this browser; export local backups before clearing browser data.

- Supabase's default email sender is best-effort and limited to 2 emails per hour. Configure custom SMTP before public rollout. The production site URL must also be set in Supabase Auth URL Configuration, and the exact site URL must be on the Redirect URLs allow list so verification and recovery links return to the website.
- Email recovery requires a verified address. Because new accounts use an internal non-routable Auth email until recovery is configured, set Supabase Auth → Email provider → **Secure email change** to OFF. The Settings flow checks the current password before requesting a change; with this setting off, Supabase sends the confirmation only to the new address. Password reset emails return users to the site to choose a new password.
- The Edge Functions send no-store headers. `vercel.json` applies only when hosted on Vercel, not on the current GitHub Pages deployment.
- Theory marking is not automatic; export a submission, mark it externally, then import the report and publish it after review.
- Automated syntax checks and browser smoke tests were run, but no guarantee of zero defects is implied. Review content before graded use.
