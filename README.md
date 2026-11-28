# Reusable Assessment Studio

A static, multi-course study and assessment workspace that runs entirely in the browser (no server, no build step, no accounts backend).

The same interface can host any course. A **course pack** JSON file supplies the course name, branding and question banks. The name inside the uploaded file is what the site displays everywhere.

## Run locally

Open `index.html` in a modern browser, or serve this folder with any static web server:

```bash
cd "Reusable site"
python3 -m http.server 8080
```

Then visit `http://localhost:8080`.

## Deploy to Vercel

1. Put these files in a Git repository (or import the folder directly).
2. Import the project in Vercel.
3. Choose **Other** as the framework preset; leave build command and output directory blank.
4. Deploy. `vercel.json` is already included.

## What is included

- Dashboard, topic practice with immediate feedback, objective and written assessments, reports, and solutions.
- Objective tests: automatic marking, question navigator, countdown, centered submit on the final question / final minute, topic and difficulty filters, and the 25% / 15% / 30% / 30% mixed blueprint.
- Theory tests: sub-questions, indicative marks and marking guidance; optional JSON export for AI-assisted marking and report import with a review/publish step.
- **Courses page**: upload course packs, switch courses, export, delete, reset progress.
- **Per-course progress**: attempts, settings and review queues are stored separately for every course, per local profile.
- **Backup**: export and import a course's progress as JSON.
- Light and dark appearance, optional activity sounds, reduced-motion support.
- Local profiles and browser-local storage; nothing is sent anywhere.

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
- Sign-in is a local username only; there is no password or server authentication. Do not use it for sensitive data.
- Profiles, course packs, attempts and photos live in this browser and can be lost if site data is cleared. Use **Profile → Export this course's progress** for backups.
- Theory marking is not automatic; export a submission, mark it externally, then import the report and publish it after review.
- Automated syntax checks and browser smoke tests were run, but no guarantee of zero defects is implied. Review content before graded use.
