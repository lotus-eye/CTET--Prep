# CTET Prep

An installable, offline study app for the CTET exam. One question per screen, instant right/wrong with the correct answer and an explanation, a Mistakes list that empties as you get questions right, and question packs loaded from JSON files.

Built as a Progressive Web App (React + TypeScript + Vite, IndexedDB via Dexie, Zod validation). It installs from Chrome on Android like a normal app, with no APK and no Play Store.

## Features

- Sections: CDP, Science, Maths, EVS, Social Studies, English, Hindi (plus any section code you add)
- Filters per section: Content / Pedagogy, topic, new questions only, all, or a random 20
- Answer reveal: green tick on the right option, red cross on hers, explanation, "why not the other options"
- Mistakes: every wrong answer is added; two right answers in a row remove it
- Starred questions, resume where she left off, session summary with "retry the wrong ones"
- Reading passages for language sections, optional Hindi version of any question (toggle button)
- Packs: import a file, share a file from WhatsApp straight into the app, or "Get new packs" from a list you host
- Progress: questions done, accuracy, streak, last 7 days, weak topics
- Backup/restore of progress to one file; "Report a problem" on any question (included in the backup)
- Text size S / M / L / XL, light / dark / follow phone, paper filter (I, II or both)
- Works fully offline after the first open; shows a "Reload" bar when you publish a new version

## Run it on your computer

Needs Node.js 20 or newer.

```bash
npm install
npm run dev          # http://localhost:5173 for development
npm run build        # production build in dist/
npm run preview      # serve dist/ at http://localhost:4173 (service worker and install work here)
```

To see it on your phone during development, run `npm run preview` and open `http://<your-laptop-ip>:4173` on the phone (same Wi-Fi). Install and file sharing need HTTPS, so test those on the deployed site.

## Put it online (free) and install on her phone

### GitHub Pages

1. Create a GitHub repository and push this folder to the `main` branch.
2. In the repository: **Settings → Pages → Source: GitHub Actions**.
3. The included workflow (`.github/workflows/deploy.yml`) validates the packs, builds and publishes on every push. The site appears at `https://<your-username>.github.io/<repo-name>/`.

The build uses relative paths (`base: './'`), so it works from any sub-folder without changes. Netlify or Cloudflare Pages also work: build command `npm run build`, output folder `dist`.

### On her Android phone (one time)

1. Open the site in **Chrome**.
2. Tap **Install** on the card at the top of the Study screen, or Chrome menu ⋮ → **Add to Home screen** → Install.
3. Open the app once while online. After that it works with no signal.

To load questions: tap **Try the sample pack**, or in WhatsApp long-press a pack file → Share → **CTET Prep**, or Packs → Import pack file.

### Updating the app

Push to `main`. Next time she opens the app with internet, a "A new version is ready → Reload" bar appears. Her packs and progress are kept (they live in IndexedDB, not in the cached app files).

## Question packs

A pack is one JSON file. The full sample with 5 questions in each section is `public/packs/sample-pack.json`; the editor schema is `src/schema/pack.schema.json`.

```json
{
  "schemaVersion": 1,
  "packId": "sci-living-world-01",
  "version": 1,
  "title": "Science: The World of the Living (set 1)",
  "paper": "II",
  "source": "practice",
  "questions": [
    {
      "id": "sci-lw01-001",
      "section": "SCI",
      "topic": "The World of the Living",
      "kind": "content",
      "question": "Which cell organelle carries out photosynthesis in a leaf cell?",
      "options": { "A": "Mitochondrion", "B": "Chloroplast", "C": "Nucleus", "D": "Vacuole" },
      "answer": "B",
      "explanation": "Chloroplasts hold chlorophyll, which traps light energy to make glucose.",
      "optionNotes": { "A": "Mitochondria release energy from food; they do not make food." }
    }
  ]
}
```

### Pack fields

| Field | Required | Notes |
| --- | --- | --- |
| `schemaVersion` | yes | Always `1` for now |
| `packId` | yes | lowercase letters, digits, hyphens; never reuse for different content |
| `version` | yes | Raise it when you change the pack; a higher version replaces the old one and keeps her progress |
| `title` | yes | Shown in the Packs tab |
| `paper` | yes | `"I"`, `"II"` or `"both"` |
| `source` | yes | `"pyq"` (past paper) or `"practice"` |
| `exam`, `description`, `createdAt`, `language` | no | Information only |
| `passages` | no | `{ "eng-p1": { "title": "...", "text": "..." } }` for reading comprehension |

### Question fields

| Field | Required | Notes |
| --- | --- | --- |
| `id` | yes | Unique across all packs and never changed (progress is stored against it). Use `<packId>-<number>` |
| `section` | yes | `CDP`, `MATH`, `SCI`, `SST`, `EVS`, `ENG`, `HIN`, or another upper-case code |
| `kind` | yes | `"content"` or `"pedagogy"` |
| `question` | yes | Plain text; `\n` for a line break; Unicode for maths (x², ½, √, π, °) |
| `options` | yes | Keys `A`–`E`, 2 to 5 options, shown in key order (never shuffled) |
| `answer` | yes | One of the option keys, e.g. `"B"` |
| `explanation` | yes | One or two sentences on why the answer is right |
| `optionNotes` | no | Why a wrong option is wrong, per key |
| `topic` | no | Becomes a topic filter inside the section |
| `passageId` | no | Key into the pack's `passages` |
| `hi` | no | Hindi version: `{ "question", "options", "explanation" }` |
| `difficulty`, `tags`, `source` | no | `source` = `{ "exam", "set", "qno" }` for past papers |
| `image` | no | `data:image/...;base64,...`, keep under 150 KB |

### What the app does on import

- Bad questions are skipped one by one with a reason ("Question 14: answer 'E' is not one of the options"); the rest import.
- Same `packId` with a higher `version`: questions are replaced, removed ones deleted, her progress kept.
- Same or lower `version`: ignored with a message.
- A question `id` already owned by another pack is skipped.

### Check packs before sending

```bash
npm run validate                    # every pack in public/packs
npm run validate -- ~/packs/new.json
```

It reports schema errors, duplicate ids and duplicate question text across packs, overlong explanations, and (if you put a `<pack>.key.json` like `{ "61": "B" }` next to a pack) any answer that disagrees with the official answer key via `source.qno`.

### "Get new packs" (optional)

Put pack files and `catalog.json` in `public/packs/` and push. The app compares the list with what is installed and offers Download / Update:

```json
{ "packs": [ { "packId": "sample-all-sections", "version": 1, "title": "Sample pack", "url": "sample-pack.json", "questionCount": 35 } ] }
```

Past-paper packs are CBSE material for personal study: keep the site unlisted (it already sends `noindex`) and do not share the link publicly.

## Project layout

```text
public/packs/          sample-pack.json, catalog.json
public/icons/          app icons
src/schema/pack.ts     Zod schema (the source of truth) + pack.schema.json
src/db/db.ts           IndexedDB tables (Dexie)
src/lib/importPack.ts  import, share-inbox, catalog
src/lib/study.ts       sessions, answer recording, Mistakes rule
src/lib/backup.ts      export / restore
src/screens/           Study, Section, Session, Mistakes, Packs, Progress, Settings
src/sw.ts              service worker: offline cache + share target
scripts/               validate-packs.ts, make-json-schema.ts
tests/e2e.py           optional end-to-end test (Python + Playwright)
```

When you change database tables later, add `this.version(2).stores({...})` in `src/db/db.ts`; never edit version 1.
