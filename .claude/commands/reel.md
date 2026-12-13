# Reel

Drive one Aira post end to end: brief → concept → Flow generation → finished post.

Two browser tabs do the work — the local app and Google Flow — plus Karan at the
approval gates. Everything between the gates is yours.

## Variables

brief: $ARGUMENTS — product URL, reference reel URL, and/or a plain description.
Ask for whatever is missing before starting; do not guess a product.

## Pick the format first

The app makes two things, and they diverge after the concept. Ask Karan which
before Phase 1 if the brief does not say:

| | Reel | Carousel |
|---|---|---|
| Output | one vertical video | still slides to swipe |
| Sized in | seconds → shots of 8s | slides |
| Audio | voiceover or lip-sync | none |
| Per item in Flow | still, then animate it | one image, and that is the asset |
| Credits | ~10 per shot, for the video | image generation only |
| After Flow | assemble with ffmpeg | upload the slides in order |

**A carousel skips Phase 3's animate step and Phase 4 entirely.** Follow the
carousel branch where one is marked; everything else is shared.

---

## Preconditions

Check all of these before touching anything. Stop and say which one failed.

1. Dev server up: `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/create` → 200.
   If not: `cd app && npm run dev` in the background, wait for the ready line.
2. Chrome connected: `mcp__claude-in-chrome__tabs_context_mcp`. If there is no tab
   group, create one.
3. Flow open on the **Aira** project, at this exact URL:

   ```
   https://flow.google.com/u/1/project/cec5126e-73e9-4974-9eba-10f8e4be1530
   ```

   **Never navigate to a bare `flow.google.com`.** The `/u/1/` is a Google account
   index, not a Chrome profile. Both accounts live in the same Chrome profile:
   `/u/0/` is Karan's (two near-empty Nov 07 projects, no Aira character) and
   `/u/1/` is Atrayee's, which holds the Aira project. A bare URL silently
   redirects to the default account, `/u/0/`, and everything downstream then
   looks merely missing rather than wrong. Always carry the `/u/1/`.

   If it shows a sign-in page, stop — Karan signs in himself.
4. The **Aira** character exists in that project: left nav → **Characters** shows a
   saved card named `Aira` beside "New character". It is the whole reason the
   per-shot reference uploads are gone. If it is missing, stop and say so rather
   than falling back to reference images silently. A `Characters` panel that opens
   straight into the *create new character* screen means the wrong project or the
   wrong account — re-check the URL above before doing anything else.

Keep two tabs for the run: one on `localhost:3000`, one on the Flow project.

---

## Phase 1 — Concept

Work in the app tab, not via curl. The UI saves drafts and reel rows as a side
effect; re-implementing those calls by hand drifts from how Karan actually works.

1. Go to `/create`.
2. Set **Format** first — the controls under it change with it.
   - Reel: target seconds, and whether she speaks on camera.
   - Carousel: slide count, and **Slide text**. That second one decides whether
     Flow draws the headline into the image (`Generate it into the image`) or the
     images come back clean for Karan to overlay (`I'll overlay it myself`). Ask
     him; do not pick for him.
3. Fill the rest: product URL(s), uploaded product images, reference reel URL.
4. Run it. Concept generation can take several minutes — wait in 10s steps, do not
   re-submit.

### Gate 1 — concept review

Show Karan, in chat and not as a screenshot:

- title, hook, caption
- **reel:** the voiceover script, then every shot's visual prompt AND spoken line,
  numbered
- **carousel:** every slide's headline, supporting line and picture description,
  numbered. Lead with the headlines — that is what the post actually says, and
  reading them in order is how he judges whether the argument lands.

Then stop. He approves, or tells you what to change in plain words — apply edits
through the editor's fields and re-show.

Two fields on a **reel** that are easy to confuse, and the reason this gate exists:

| Field | Reaches |
|---|---|
| Voiceover box | the TTS narration track and the on-screen captions |
| Per-shot spoken line | the words Aira actually says in the Flow render |

An edit to the Voiceover box does **not** change what she says on camera. If he
asks to change a spoken line, edit the per-shot field. A carousel has neither
field — it has a headline per slide, and that is the only copy there is.

---

## Phase 2 — Flow package

Click **Get Flow package** (**Get slide prompts** on a carousel). This saves the
draft, so the run survives a reload. Note the draft id — later phases need it.

---

## Phase 3 — Generate in Flow

Switch to the Flow tab.

### Carousel branch

One generation per slide, and the image that comes back **is** the finished slide.
There is no animate step. Do not paste a video prompt and do not spend a Veo
credit here — the app deliberately stops emitting one for a carousel, so if you
find yourself holding a video prompt, you are on the wrong draft.

For each slide in order, paste the run sheet's slide prompt. It already carries
the 4:5 framing, the continuity wording and — when Karan chose to bake the text
in — the headline, spelled out, plus a restriction permitting only those words in
the frame.

When the text is baked in, **check the spelling of every rendered word** against
the headline in the run sheet before moving on. Generators misspell, and a wrong
letter means re-generating that slide. Say what it rendered; do not assume.

Then go to Gate 2, and skip Phase 4 — there is nothing to assemble. Karan
downloads the slides in order and uploads them to Instagram as one post. The
caption and hashtags are on the draft page.

### Reel branch

For each shot in order:

1. Type into the prompt box at the bottom of the right-hand agent panel.
   Reference the character **by name**; do not upload reference images:

   ```
   Generate an 8-second video of Aira. <visualPrompt>
   She looks at the camera and says: "<dialogue>"
   ```

   Omit the second line when the shot has no dialogue.

2. **8 seconds, always.** Veo 3.1 renders a fixed 8-second clip. Ask for any other
   length and it stops to tell you so, which costs a round trip. `SHOT_SECONDS` in
   `app/src/lib/cost.ts` is the single source of truth and the concept is planned
   against it — if that constant ever changes, change it here too.

3. Flow asks to confirm before spending credits (~10 per video). **This is Karan's
   gate, not yours.** Show him the shot number and the prompt, let him click
   Approve. Do not tick "Always approve in project" — it removes the only brake on
   credit spend.

4. Renders take minutes. Do not poll in a tight loop. Set up the shot, hand it to
   him, and wait to be told to continue.

### Gate 2 — per shot or slide

After each generation, show him the result and ask: keep, or redo with a changed
prompt? Only move on once he says keep.

To redo one, use the run sheet's **Revise** box rather than editing the prompt
by hand: it rewrites that item alone, holds the others fixed as finished work,
and tells you when the change cannot be contained — which hand-editing will not.

---

## Phase 4 — Assemble (reel only)

Skip this entirely on a carousel. `/assemble` stitches video clips; a carousel has
none, and the app hides the button for exactly that reason.

1. He downloads the approved clips (Chrome asks his permission for every download —
   expected, do not try to route around it).
2. Back in the app tab, go to `/assemble`, upload the clips **in shot order**, run it.
3. ffmpeg runs locally and can take a few minutes on a long reel.
4. Open the finished reel under `/reels` and report where the file landed.

---

## Report

When it is done, state plainly:

- the draft id and the reel's path on disk
- how many shots rendered, and how many were redone
- total runtime
- anything that failed, in the words the tool used — never a cleaned-up version

## Guardrails

- **Never approve a Flow credit spend on his behalf.** Every generation costs real
  money on his account. Setting up the prompt is yours; clicking Approve is his.
- Never tick "Always approve in project".
- Do not touch `character/refs/` or the Aira character in Flow. The persona is
  deliberately locked; a stray reference image changes her face in every future reel.
- If a browser action fails 2–3 times, stop and describe what happened. Do not keep
  retrying selectors — Flow's UI shifts, and silent retries burn his usage.
- If the concept's shot count looks wrong for the target length, check
  `SHOT_SECONDS` before blaming the model.
- Credits are spent on **Atrayee's** account, not Karan's — the Aira project lives
  there. Her balance is the one that matters when sizing a run.
- Never paste a video prompt during a carousel run. One Veo call turns a finished
  slide into a bill for nothing.
