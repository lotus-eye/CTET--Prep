# CTET Prep

A free study app for the CTET exam. It installs from the browser, works offline, and keeps all progress on the device. No account, no server, no ads.

Built as a Progressive Web App with React, TypeScript and Vite. Data is stored in IndexedDB (Dexie) and question packs are checked with Zod.

## What it does

- **Practice:** one question per screen, with the correct answer and an explanation straight away
- **Daily practice:** one tap starts a mix of past mistakes and new questions, with a daily goal and streak
- **Mistakes:** every wrong answer is collected, grouped **by section or by pack**, and can be reviewed or practised. Two right answers in a row move a question to Fixed
- **Mock test:** choose sections and length, with a clock at one minute per question. Answers stay hidden until the end
- **Progress:** accuracy by section and by pack, weak topics, the last 7 days and recent sessions
- **Question packs:** a practice test is built in; more are JSON files, downloaded from a list hosted with the app or added by hand
- **Backup:** one file holds all progress and packs, and can be moved to another phone
- Reading passages, stars, text size, dark mode, Paper I / II filter

## Install the app

| Device | How |
| --- | --- |
| Android | Open the link in Chrome, then tap **Install** or menu ⋮ → **Add to Home screen** |
| iPhone | Open the link in Safari, then Share → **Add to Home Screen** |
| Computer | Open the link in any browser |

Open it once while online. After that it works without a connection.

## Publish your own copy

You do not need anything installed on your computer.

1. Fork this repository.
2. Go to **Settings → Pages → Source** and choose **GitHub Actions**.
3. Push to `main`, or run the workflow from the **Actions** tab. The app appears at `https://<username>.github.io/<repository>/`.

Netlify and Cloudflare Pages also work: build command `npm run build`, output folder `dist`.

## Send updates to people using the app

| To change | Do this | What they see |
| --- | --- | --- |
| The app | Push to `main` | "A new version is ready" with a Reload button |
| Add questions | Put the pack file in `public/packs/` and push | A card offering the new pack on the Study screen |
| Fix questions | Edit the pack, **raise its `version`**, and push | The same card, offering the new version |

`public/packs/practice-test.json` is added automatically the first time someone opens the app. To change what everyone starts with, replace that file.

The list of packs (`catalog.json`) is rebuilt automatically. Nobody has to reinstall anything.

**Progress carries over.** Answers are stored on each device, separately from the app's files, so updating never clears them. To keep it that way:

- Do not change the site's address. A new address is a new, empty app to the browser.
- Do not change a question's `id` or a pack's `packId`. Progress is stored against them.
- Do not rename the database or edit `version(1)` in `src/db/db.ts`. Add a `version(2)` instead.

To move to another phone: **Settings → Backup and new phone**, save a file, then choose that file on the new phone. Uninstalling the app or clearing its data deletes progress, so save a file first.

## Question packs

A pack is one JSON file. See `public/packs/practice-test.json` for a full example; `src/schema/pack.schema.json` gives autocomplete in editors.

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
      "explanation": "Chloroplasts hold chlorophyll, which traps light energy to make glucose."
    }
  ]
}
```

### Pack fields

| Field | Required | Notes |
| --- | --- | --- |
| `schemaVersion` | yes | Always `1` |
| `packId` | yes | Lowercase letters, digits, hyphens. Never reuse for different content |
| `version` | yes | Raise it with every change. A higher version replaces the old one and keeps progress |
| `title` | yes | Shown in the app |
| `paper` | yes | `"I"`, `"II"` or `"both"` |
| `source` | yes | `"pyq"` (past paper) or `"practice"` |
| `description` | no | Shown on the pack's page |
| `passages` | no | `{ "eng-p1": { "title": "...", "text": "..." } }` for reading comprehension |
| `exam`, `createdAt`, `language` | no | Information only |

### Question fields

| Field | Required | Notes |
| --- | --- | --- |
| `id` | yes | Unique across all packs and never changed. Use `<packId>-<number>` |
| `section` | yes | `CDP`, `MATH`, `SCI`, `SST`, `EVS`, `ENG`, or another upper-case code |
| `kind` | yes | `"content"` or `"pedagogy"` |
| `question` | yes | Plain text. `\n` for a line break; Unicode for maths (x², ½, √, π, °) |
| `options` | yes | Keys `A`–`E`, 2 to 5 options, shown in key order |
| `answer` | yes | One of the option keys |
| `explanation` | yes | One or two sentences on why the answer is right |
| `topic` | no | Becomes a filter inside the section |
| `passageId` | no | Key into the pack's `passages` |
| `difficulty`, `tags`, `source` | no | `source` is `{ "exam", "set", "qno" }` for past papers |
| `image` | no | `data:image/...;base64,...`, under 150 KB |

Bad questions are skipped one by one with a reason; the rest of the pack is still added.

Only publish questions you have the right to share.

## Development

Needs Node.js 22.18 or newer.

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # production build in dist/
npm run preview      # serve dist/ at http://localhost:4173 (offline mode and install work here)
npm run validate     # check every pack in public/packs, or: npm run validate -- my-pack.json
npm run lint
```

`npm run validate` reports schema errors, duplicate ids and repeated questions. With a `<pack>.key.json` next to a pack (`{ "61": "B" }`), it also compares answers with the official key using `source.qno`.

```text
public/packs/          question packs; catalog.json is generated
src/schema/pack.ts     pack format (Zod)
src/db/db.ts           database tables (Dexie)
src/lib/study.ts       sessions, marking, mistakes
src/lib/catalog.ts     finding and downloading new packs
src/lib/importPack.ts  adding pack files
src/lib/backup.ts      save and restore progress
src/screens/           one file per screen
src/sw.ts              service worker: offline cache, files shared into the app
scripts/               pack validation, catalog and schema generation
tests/e2e.py           end-to-end test (Python + Playwright)
```
