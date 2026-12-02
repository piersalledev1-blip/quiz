# MAT 101 Studio Integration Plan

Status: approved for collaborative implementation on the integration branch. This is a plan and source audit, not a claim that the merged application is already implemented.

## Repository strategy

- Keep `main` unchanged.
- Work on `integration/mat101-studio-20261202`.
- Treat this repository's existing HTML/CSS/JavaScript + Supabase application as the target runtime.
- Port the MAT 101 product requirements, assessment workflows and academic content into the target; do not transplant the separate Manus/React/tRPC/MySQL runtime or its authentication stack.
- Deliver through a reviewable pull request. Do not merge or replace production until the owners approve and the integrated build passes QA.

## Source comparison

### Target repository (this repository)
- Frontend: static HTML, CSS and JavaScript (`index.html`, `css/`, `js/app.js`, `js/cloud.js`, `js/auth.js`).
- Backend: Supabase Auth and Edge Functions (`supabase/functions/account`, `supabase/functions/quiz`).
- Existing features: account recovery, cloud quiz/attempt persistence, course-pack handling, AI assistant and question import/export.
- Current course-pack model is still substantially browser/local-first. Course catalogue and shared course banks need server-side persistence and authorization before this can safely become a multi-user course platform.

### MAT 101 source archive reviewed
- The available MAT 101 database-backed release is a separate React + TypeScript + tRPC + Drizzle/MySQL + Manus-platform application.
- Its feature modules include dashboard, assessment setup/session, reports, solutions, resources, profile menu and AI assistant.
- A later multi-course archive adds CoursesPage and CourseWorkspace, but its course catalogue/workspace data is stored in localStorage. Its own roadmap notes that theory session grading is incomplete and course workspaces do not sync across accounts/devices.
- These React/Manus services are not directly compatible with the target's Supabase/vanilla-JS runtime. Port product behavior and validated content, not platform-specific authentication or server code.

## Product target

Preserve the target's reusable multi-course foundation and integrate the MAT 101 experience as its first complete course. Within a selected course, the agreed primary navigation is:
1. Dashboard
2. Objective Test
3. Theory Test
4. Review and Reports
5. Solutions and Explanation

Keep account/profile settings, course selection, privacy and support as platform-level features. Preserve the agreed dashboard composition: MAT 101/course banner, Overview, then Quick Access; do not add speculative statistics.

## Implementation workstreams

### 1. Data model and migration
- Add a server-managed course catalogue with stable course IDs, course code, title, description, visibility/status and timestamps.
- Add course topics and versioned question-bank records with course ID, topic ID, assessment kind, difficulty, prompt, choices, answer key, explanation/model answer, rubric, provenance and review status.
- Add user-owned assessment attempts, responses, grading summaries and completion state with course ID and assessment kind.
- Enforce ownership and role checks in Edge Functions and database policies. Students may read published course content and only read/write their own attempts. Only authorized course editors may publish or change shared banks.
- Keep answer keys out of any public/client response until submission/grading requires them; grade on the server where feasible.
- Add indexes, constraints, migration rollback notes and seed/import idempotency.

### 2. Course and question-bank import
- Convert MAT 101 objective and theory content into the target's canonical question schema.
- Preserve question IDs, topic, difficulty, answer, explanation, source/provenance and any rubric/model-answer data.
- Validate schema, duplicate IDs, missing answers, invalid option indexes, unsupported question types and topic coverage before importing.
- Keep the MAT 101 lecture/resource files and provenance attached to the course. Mark externally sourced or generated questions distinctly for academic review.
- Do not silently claim an academic verification that has not been performed.

### 3. Objective Test
- Match the agreed order: Objective Overview, Test Overview, Settings Centre, Start.
- Settings: topics, difficulty, question count and editable suggested time.
- Persist attempts and responses; support safe resume, submission, score calculation and explanations.
- Keep answer keys protected from pre-submission client access.

### 4. Theory Test
- Reuse the Objective setup structure, changing the response method to written/worked solutions.
- Store the student's response and question-specific rubric/model answer.
- Provide transparent AI-assisted feedback with criterion-level marks and an explicit review state; do not silently treat unreviewed AI grades as authoritative.

### 5. Review, Reports, Solutions
- Implement Overview, Objective and Theory report views.
- Include attempt history, topic-level evidence, grading status and export/import workflow.
- Provide worked explanations and model solutions linked to the exact question and attempt.
- Never fabricate performance data; show empty states when no attempts exist.

### 6. AI
- Reuse the existing authenticated AI endpoint and provider configuration.
- Add course/topic context and uploaded learning materials as bounded context.
- Generate drafts into a reviewable question-bank workflow, not directly into the published bank.
- For theory marking, require a rubric, evidence-linked feedback, confidence/needs-review status and manual override.

### 7. QA and release
- Unit/schema tests for course and question imports.
- Integration tests for signup/login, course access, cross-account data isolation, attempt resume/submit, objective grading, theory grading states, AI authorization, export/import and account recovery.
- Verify keyboard access, responsive layouts, dark/light theme and error/empty/loading states.
- Run dependency/build checks and deploy a preview only after required environment variables and Supabase migrations are verified.
- Create a pull request with screenshots, migration instructions, test evidence and known limitations. Production merge/deployment remains an owner decision.

## Known risks and decisions

- The target's current course-pack implementation does not yet provide a complete server-managed course catalogue and shared bank. This is foundational work, not a cosmetic change.
- The MAT 101 multi-course React archive is not the same runtime as this target; direct file copying would break imports, routing, auth and backend assumptions.
- Existing quiz/attempt tables may be reusable for some workflows, but a course-aware content schema is still needed.
- Do not commit Supabase service-role keys, provider secrets, student data or real account credentials.
- Preserve existing production data and main branch throughout the integration.
