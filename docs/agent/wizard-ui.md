---
type: topic
title: Wizard Interface
description: How the v2 wizard is put together (steps, reply trail, example stage, window colour), and the rules for its copy, problem pages, motion, accessibility and content security policy.
scope: src/App.tsx, src/wizard, src/stage, src/ui, src/panels, src/styles, tests/ui
especially_when:
  - Adding or rewording an error, a warning or a how-to guide.
  - Adding or reordering a wizard step, or changing when someone may continue.
  - Changing the preview, its animation, or adding an export format.
  - An animation works in `pnpm dev` but not in the packaged app.
  - Writing or debugging Playwright tests that use the fake desktop.
tags: [wizard, motion, framer-motion, AnimatePresence, csp, stage, StepTrail, fakeDesktop, playwright, dark-mode, reduced-motion]
status: active
last_checked: 2026-12-23
sources:
  - src/App.tsx
  - src/wizard/steps.ts
  - src/wizard/guides.tsx
  - src/domain/exporter/errors.ts
  - src/stage/scene.ts
  - src/stage/Stage.tsx
  - tests/ui/app.ts
related:
  - ./product-architecture.md
  - ../../AGENTS.md
---

# Shape

- One question per screen. General edition: Messages, Format, Dates, Save. Spenlio edition: Messages, Dates, Save, with the two finance layouts on Save.
- A first launch shows a welcome page. Later launches go straight to Save, or to the first saved answer that no longer works (`landingStep`).
- Answers read as chat replies. The chosen option is a sent bubble; on Continue it flies to its place in the trail at the top, where any answer can be reopened.
- The right side is the *stage*: one set of invented messages that sits on a phone, then takes the shape of the chosen format, then goes into the folder. Never show real messages there.
- The window's colour follows the format through `data-tone` and the registered `--tone` property.

# Where things live

| Concern | File |
| --- | --- |
| Step order, answers, blockers, landing step (pure) | `src/wizard/steps.ts` |
| What the stage shows for each choice (pure) | `src/stage/scene.ts`, `src/stage/samples.ts` |
| How the stage moves | `src/stage/Stage.tsx`, `src/stage/Folder.tsx` |
| Backup scan, folder check, export tool, runs | `src/hooks/` |
| Shared timing (`settle`, `glide`, `leave`) | `src/ui/motion.ts` |

Change a rule in the pure module and its unit test first, then the component. A new format needs a `Surface` in `scene.ts` and matching `.on-<surface>` styles.

# Rules

- Continue is never disabled. If something is missing, say what in the line beside the button.
- All three CSV layouts stay one click from Spreadsheet in the general edition. Do not move the Spenlio layouts behind a disclosure.
- The footer buttons share one place on screen, so the second half of a double-click is ignored there. Without that, it presses Stop right after Save.
- Ask for the backup password on Save only, and clear it after every run.
- Say what will happen to existing files before the run: a new dated folder, or a replaced Spenlio file. Never tell anyone to delete files.
- Stopping is a choice, not an error; keep it visually apart from failure. It must work at once, also while the export tool downloads.
- An open panel makes the rest of the page unreachable. Problems inside a panel are shown in it, and notices are rendered in it too.
- Searches nobody asked for, such as on window focus, must not change what someone is reading.
- Do not report success from exit code 0 alone. `conversationCount` of 0 means nothing matched.

# When something goes wrong

- Write for a 12-year-old: a title that says what happened, one or two reassuring sentences, then steps with one small action each. No error codes, file names or program names unless they must look for one.
- The main button does the fix, or takes them to the exact place. `errors.ts` says what is wrong (`Recovery`), and `fixesFor` in `App.tsx` gives the buttons. Steps name buttons in “curly quotes”, which `Steps` shows in bold, so the words must match the button exactly.
- The original error stays under "For someone helping you", with **Copy details**.
- A second button needs a `hint` in `fixesFor`, which becomes the last step. The test "only names buttons that are there" checks that every button named in a step exists.
- Warn before steps that change the phone, and say what they remove. Name the dangerous neighbour too, such as **Erase All Content and Settings**.
- Suggest Downloads for a new folder, not Documents: Windows ransomware protection can block Documents.
- Give the next action even when nothing changed, such as after **Look again** finds nothing.
- Follow Apple's and Microsoft's own button names in guides (`src/wizard/guides.tsx`), and check them against the linked page when changing a guide.
- After adding a rule to `errors.ts`, add a Playwright test that presses the button and checks that the problem is gone.

# Motion

- Import `* as m from "motion/react-m"` inside the `LazyMotion` provider. `motion.div` throws in strict mode.
- Do not use `AnimatePresence mode="popLayout"`: it injects a `<style>` tag, which the production policy blocks. Steps share one grid cell, and `useLeavingStyle` takes leaving messages out of the layout.
- Give nested coloured parts no colour transition of their own. `--tone` already animates, and a second transition lags behind it.
- Leaving steps are `inert` and hidden from assistive technology.
- Focus lands on `data-autofocus="first"`, else the chosen reply, else the question.
- `MotionConfig reducedMotion="user"` covers Motion; CSS keyframes and Web Animations need their own `prefers-reduced-motion` check.

# Testing

- `pnpm test:ui` builds both editions and runs them in Edge with the production policy. Any console error, blocked content or outside request fails the test.
- `tests/ui/fakeDesktop.ts` stands in for the Tauri side. When a command's result changes in Rust, change it there too; nothing checks that they agree.
- Check worst-case content at the minimum window size of 1040 × 720: long device names, long folder names, and a one-row spreadsheet.
