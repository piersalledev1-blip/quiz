> **Historical package note:** this document describes the package as originally received. The live site in this folder uses the QA-final 106-item objective bank and the multi-course build; see `README.md`.

# MAT 101 Assessment Studio — package update audit

## Changes in this package
- Added 15 original, multi-step objective questions tagged Hard across the syllabus topics. Objective bank now has 310 questions; theory bank has 42 written prompts with indicative marking points.
- Objective Mixed assessment selection follows a 25% mixed-selection / 15% Easy / 30% Intermediate / 30% Hard blueprint when each pool has enough items. If a selected topic subset cannot supply a quota, the remaining places are filled from eligible questions.
- Hard mode now filters only Hard-tagged questions.
- Dashboard Practice Bank shows total count and separate objective/theory counts.
- Submit button is centered and appears only on the final question or during the final minute.
- AI report export includes a dropdown to select a saved assessment.
- Added optional synthesized activity sounds with a mute toggle, reduced-motion support, and restrained sign-in/score feedback animation.

## Automated checks
- `node --check app.js`: passed.
- Objective bank: 310 items; all answer indices valid; all options unique; no exact duplicate stems; all 14 topics represented.
- Theory bank: 42 items; valid JSON; 42 unique IDs; all 14 topics represented.
- `vercel.json` retained; ZIP integrity checked.

## Limits
The Mixed blueprint is quota-based and may be adjusted when the chosen topic subset lacks enough items in a category. Automated checks do not establish that every question is pedagogically ideal or that every browser interaction is defect-free. A live browser/device test and instructor review remain appropriate before relying on this for graded assessment. This is a study aid, not an official exam resource.
