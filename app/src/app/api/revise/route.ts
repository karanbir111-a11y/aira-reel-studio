import { NextResponse } from "next/server";
import { reviseShot } from "@/lib/claude";
import { respellHinglish } from "@/lib/hinglish";
import { buildFlowPackageFor } from "@/lib/flow";
import { readDraft, writeDraft } from "@/lib/drafts";
import { scrapeProducts, productsBrief } from "@/lib/product";
import { audioModeOf, type Draft } from "@/lib/types";

export const maxDuration = 300;

/**
 * Revises one shot of a saved draft against operator feedback.
 *
 * The point is a local edit: the operator has the other clips as finished video
 * and will re-render only this one. So when the model reports that the feedback
 * cannot be contained in this shot, nothing is written - a saved draft whose
 * prompts no longer match the rendered clips is worse than no edit at all.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const id = String(body.id ?? "").trim();
    const shotIndex = Number(body.shotIndex);
    const feedback = String(body.feedback ?? "");

    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
    if (!Number.isInteger(shotIndex) || shotIndex < 0) {
      return NextResponse.json({ error: "shotIndex must be a shot number" }, { status: 400 });
    }
    if (!feedback.trim()) {
      return NextResponse.json({ error: "Say what needs to change" }, { status: 400 });
    }

    const draft = readDraft(id);
    if (!draft) return NextResponse.json({ error: "Draft not found" }, { status: 404 });
    if (!draft.concept.scenes[shotIndex]) {
      return NextResponse.json(
        { error: `Shot ${shotIndex + 1} is not in this draft` },
        { status: 400 }
      );
    }

    // The full brief, not the visual one: Claude is writing copy here, and the
    // price and the blurb are what a spoken line is built from.
    let product: string | undefined;
    if (draft.productUrls.length) {
      const products = await scrapeProducts(draft.productUrls);
      if (products.length) product = productsBrief(products);
    }

    const carousel = draft.format === "carousel";

    const revised = await reviseShot({
      concept: draft.concept,
      shotIndex,
      feedback,
      product,
      speaking: draft.speaking,
      language: draft.language ?? draft.concept.language ?? "hinglish",
      format: draft.format,
    });

    // Same as at generation: the revised line is stored the way it is spoken.
    const language = draft.language ?? draft.concept.language ?? "hinglish";
    const result =
      draft.speaking && language === "hinglish"
        ? { ...revised, dialogue: respellHinglish(revised.dialogue).text }
        : revised;

    if (!result.applied) {
      return NextResponse.json({ ...result, saved: false });
    }

    const scenes = draft.concept.scenes.map((s, i) =>
      i === shotIndex
        ? carousel
          ? { ...s, visualPrompt: result.visualPrompt, headline: result.headline, body: result.body }
          : {
              ...s,
              camera: result.camera,
              visualPrompt: result.visualPrompt,
              dialogue: result.dialogue,
              delivery: result.delivery,
              ambience: result.ambience,
              sfx: result.sfx,
            }
        : s
    );

    // Captions are timed from voiceoverScript, so a changed line has to reach
    // it or the burned-in text drifts out of sync with the new audio. A
    // carousel has no caption track, and rebuilding this from empty dialogues
    // would only overwrite the field with "".
    // Only on-camera dialogue makes up the caption script. Narration and a
    // voiceless reel keep theirs as written - rebuilding from empty dialogue
    // would wipe the narration.
    const concept = carousel || audioModeOf(draft) !== "speaks"
      ? { ...draft.concept, scenes }
      : {
          ...draft.concept,
          scenes,
          voiceoverScript: scenes
            .map((s) => (s.dialogue ?? "").trim())
            .filter(Boolean)
            .join(" "),
        };

    const flow = await buildFlowPackageFor({
      concept,
      draftId: draft.id,
      productUrls: draft.productUrls,
      // Drafts saved before product images existed have no field here, and a
      // rebuild must not silently drop the lock wording from the other shots.
      productImages: draft.productImages ?? draft.flow.productImageUrls ?? [],
      // Without these the rebuild hands a carousel back its video prompts and
      // drops the burned-in slide copy from every other slide.
      format: draft.format,
      slideTextMode: draft.slideTextMode,
    });

    const shots = { ...draft.shots };
    const previous = shots[String(shotIndex)];
    shots[String(shotIndex)] = {
      // The clip on disk is now the old version of this shot, so it stops
      // counting as rendered until the operator brings the new one back.
      rendered: false,
      revisions: [...(previous?.revisions ?? []), feedback.trim()],
    };

    const updated: Draft = { ...draft, concept, flow, shots };
    writeDraft(updated);

    return NextResponse.json({ ...result, saved: true, draft: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
