import fs from "fs";
import path from "path";
import {
  readCharacter,
  characterVisualBlock,
  characterVoiceBlock,
  preservationBlock,
  VOICELESS_BLOCK,
} from "./character";
import { redactTerms, personaReferences } from "./video/produce";
import { scrapeProducts, productsVisualBrief, redactionTerms } from "./product";
import { respellHinglish } from "./hinglish";
import type { FlowPackage, FlowShot, PostFormat, SlideTextMode, VideoConcept } from "./types";

export type { FlowPackage, FlowShot };

/*
 * Builds the copy-paste package for Google Flow.
 *
 * Flow has no API, so the pipeline stops at the brief. Each shot carries two
 * prompts: one to generate the still, one to animate it. Generating the still
 * inside Flow (or any chat tool the user already subscribes to) keeps this
 * step free - the storyboard here is optional, not a prerequisite.
 *
 * Flow is stateless between generations, so the character block repeats on
 * every shot; stating it once is exactly how the face drifts.
 */

/** The identity text to paste alongside the reference image, every time. */
export function characterPrompt(): string {
  const c = readCharacter();
  return [
    `CHARACTER REFERENCE (use the attached image as the exact likeness):`,
    characterVisualBlock(c),
    ``,
    `VOICE: ${characterVoiceBlock(c)}`,
    ``,
    `This is a fully AI-generated fictional character. No real person, celebrity or`,
    `public figure is depicted, referenced or named. Keep her face, hair, skin tone`,
    `and marks identical in every shot.`,
  ].join("\n");
}

export function buildFlowPackage(opts: {
  concept: VideoConcept;
  draftId?: string;
  characterImageUrl: string;
  product?: string;
  /** Local URLs of product reference photographs the operator will attach. */
  productImages?: string[];
  redact?: string[];
  reelsDir?: string;
  format?: PostFormat;
  slideTextMode?: SlideTextMode;
}): FlowPackage {
  const {
    concept,
    draftId,
    characterImageUrl,
    product,
    productImages = [],
    redact = [],
    reelsDir,
    format = "reel",
    slideTextMode = "separate",
  } = opts;
  const carousel = format === "carousel";
  const character = readCharacter();
  const speaking = concept.scenes.some((s) => (s.dialogue ?? "").trim());
  const voiceless = !carousel && concept.audio === "none";
  // Older concepts carry no language, and every one of them was Hinglish.
  const language = concept.language ?? "hinglish";

  const removed = new Set<string>();
  // Keyed by original word so the same respelling across shots reports once.
  const respelled = new Map<string, string>();

  // The product description carries the brand name, and a brand named after a
  // person is what gets a generation refused. Describe the item, not the label.
  const safeProduct = product ? redactTerms(product, redact) : undefined;
  safeProduct?.removed.forEach((t) => removed.add(t));

  const videoLocks = preservationBlock({
    character,
    product: safeProduct?.text,
    productImages: productImages.length,
    speaking,
    voiceless,
    language,
  });
  const burnsInText = carousel && slideTextMode === "embedded";
  const imageLocks = preservationBlock({
    character,
    product: safeProduct?.text,
    productImages: productImages.length,
    target: "image",
    // Otherwise the block's blanket ban on on-screen text lands after the
    // instruction to draw the headline, and cancels it.
    textInFrame: burnsInText,
  });

  let hasStoryboard = false;

  const unit = carousel ? "SLIDE" : "SHOT";

  const shots: FlowShot[] = concept.scenes.map((scene, i) => {
    const visual = redactTerms(scene.visualPrompt, redact);
    const line = redactTerms((scene.dialogue ?? "").trim(), redact);
    // Veo's own prompt formula is cinematography, subject, action, context,
    // style - in that order, with cinematography called the strongest lever on
    // tone. These are optional on the scene so that drafts written before the
    // fields existed still build; they just render without those lines.
    const camera = redactTerms((scene.camera ?? "").trim(), redact);
    const delivery = redactTerms((scene.delivery ?? "").trim(), redact);
    const ambience = redactTerms((scene.ambience ?? "").trim(), redact);
    const sfx = redactTerms((scene.sfx ?? "").trim(), redact);
    [camera, delivery, ambience, sfx].forEach((f) =>
      f.removed.forEach((t) => removed.add(t))
    );
    // Slide copy is brand-facing text the operator will publish, so it goes
    // through redaction too: a brand name that gets a generation refused is
    // the same brand name whether it is spoken or printed on the slide.
    const headline = redactTerms((scene.headline ?? "").trim(), redact);
    const bodyLine = redactTerms((scene.body ?? "").trim(), redact);
    [...visual.removed, ...line.removed, ...headline.removed, ...bodyLine.removed].forEach(
      (t) => removed.add(t)
    );

    // The generator reads the dialogue with English letter rules, so a Hindi
    // word has to be spelled the way an English reader would have to spell it
    // to say it right. Dialogue only - the visual prompt is not spoken, and
    // the voiceover script becomes on-screen captions and stays readable.
    // English lines are left alone: the respelling would turn English "main"
    // into "mei".
    const spoken =
      language === "english" ? { text: line.text, changes: [] } : respellHinglish(line.text);
    spoken.changes.forEach((c) => respelled.set(c.from, c.to));

    const stillPath =
      draftId && reelsDir ? path.join(reelsDir, draftId, `shot${i}.png`) : "";
    const stillExists = Boolean(stillPath && fs.existsSync(stillPath));
    if (stillExists) hasStoryboard = true;

    const alsoAttach = productImages.length
      ? ` Attach the product photograph${productImages.length > 1 ? "s" : ""} too.`
      : "";

    const first = carousel
      ? `This is the first slide. It sets the location, lighting and her outfit for the whole carousel.${alsoAttach}`
      : `This is the establishing shot. It sets the location, lighting and her outfit for the whole reel.${alsoAttach}`;
    const later = `Match ${unit.toLowerCase()} 1 exactly: same location, same lighting, same outfit and jewellery. Only her pose and the framing change. Attach ${unit.toLowerCase()} 1's image alongside the character reference.${alsoAttach}`;
    const continuity = i === 0 ? first : later;

    // Built here rather than in the concept so that switching the toggle only
    // rebuilds the package. Asking Claude for the words again would re-roll
    // copy the operator may already have approved.
    const burnIn =
      burnsInText && headline.text
        ? [
            `Render this text in the frame, in a clean modern sans-serif, high contrast`,
            `against the background, well clear of her face and of the product:`,
            ``,
            `HEADLINE (largest, upper third): ${headline.text}`,
            bodyLine.text ? `SUBHEAD (smaller, directly beneath): ${bodyLine.text}` : "",
            ``,
            `Spell every word exactly as written above. Do not add any other text,`,
            `caption, watermark, number or logo anywhere in the image.`,
          ]
            .filter((x) => x !== "")
            .join("\n")
        : "";

    const aspect = carousel
      ? `Vertical 4:5 portrait composition, photorealistic, natural lighting.`
      : `Vertical 9:16 portrait composition, photorealistic, cinematic lighting.`;

    return {
      index: i,
      imageUrl: stillExists ? `/reels/${draftId}/shot${i}.png` : undefined,
      imagePrompt: [
        carousel
          ? `SLIDE ${i + 1} OF ${concept.scenes.length}`
          : `STILL FOR SHOT ${i + 1} OF ${concept.scenes.length}`,
        visual.text,
        continuity,
        aspect,
        burnIn,
        imageLocks,
      ]
        .filter(Boolean)
        .join("\n\n"),
      // A slide is the finished asset. There is nothing to animate, and
      // handing the operator a video prompt here is how credits get spent on
      // a deliverable that was already done.
      videoPrompt: carousel
        ? undefined
        : [
            // A voiceless reel opens with its zero-audio instruction, ahead of
            // everything else in the prompt.
            voiceless ? VOICELESS_BLOCK : "",
            `SHOT ${i + 1} OF ${concept.scenes.length}`,
            // Cinematography first, then the scene. Veo's guide puts the shot
            // before the subject, and the framing line rides with it because
            // the renderer has to be told the delivery format too.
            [
              // Claude writes the phrase without a terminator, so one is added
              // here rather than letting it run into the framing sentence.
              camera.text ? camera.text.replace(/[.\s]*$/, "") + "." : "",
              `Vertical 9:16 portrait framing, photorealistic, cinematic colour.`,
            ]
              .filter(Boolean)
              .join(" "),
            visual.text,
            // Veo takes the spoken line in quotation marks inside a sentence
            // that describes the delivery. A colon before the quote, and the
            // delivery left unsaid, is not the shape its guide documents.
            spoken.text
              ? `She looks into the lens and says${
                  delivery.text ? `, ${delivery.text}` : ""
                }, "${spoken.text}"`
              : "",
            // "Ambient noise:" and "SFX:" are Veo's own labels for the audio
            // pass. Naming the soundscape is not decoration: a clip that asks
            // for no sound at all is the case where that pass has been seen to
            // fail outright, taking the whole generation with it.
            // A voiceless reel asks for zero audio, so naming a soundscape
            // would contradict it.
            [
              !voiceless && ambience.text ? `Ambient noise: ${ambience.text}` : "",
              !voiceless && sfx.text ? `SFX: ${sfx.text}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
            videoLocks,
          ]
            .filter(Boolean)
            .join("\n\n"),
      dialogue: line.text,
      headline: headline.text || undefined,
      body: bodyLine.text || undefined,
    };
  });

  return {
    format,
    slideTextMode: carousel ? slideTextMode : undefined,
    characterPrompt: characterPrompt(),
    characterImageUrl,
    productImageUrls: productImages,
    shots,
    caption: concept.caption,
    hashtags: concept.hashtags,
    removedTerms: [...removed],
    respellings: [...respelled].map(([from, to]) => ({ from, to })),
    hasStoryboard,
  };
}

/**
 * The whole hand-off: scrapes the products, mirrors the persona reference into
 * public/ so it can be downloaded, and builds the prompts.
 *
 * Shared by the flow route and the revise route. Rebuilding one shot's prompts
 * has to reproduce the others byte for byte - the continuity wording is what
 * stops the renderer inventing a new room - so both paths must go through one
 * function rather than two that agree today.
 */
export async function buildFlowPackageFor(opts: {
  concept: VideoConcept;
  draftId?: string;
  productUrls?: string[];
  productImages?: string[];
  format?: PostFormat;
  slideTextMode?: SlideTextMode;
}): Promise<FlowPackage> {
  const {
    concept,
    draftId,
    productUrls = [],
    productImages = [],
    format = "reel",
    slideTextMode = "separate",
  } = opts;

  let product: string | undefined;
  let redact: string[] = [];
  if (productUrls.length) {
    const products = await scrapeProducts(productUrls);
    if (products.length) {
      // The visual brief, not the full listing: the lock block repeats in
      // every shot prompt, and a spec sheet there drowns out the scene.
      product = productsVisualBrief(products);
      redact = redactionTerms(products);
    }
  }

  const refs = personaReferences();
  let characterImageUrl = "";
  if (refs[0]) {
    const previewDir = path.join(process.cwd(), "public", "character");
    fs.mkdirSync(previewDir, { recursive: true });
    const name = `ref0${path.extname(refs[0])}`;
    fs.copyFileSync(refs[0], path.join(previewDir, name));
    characterImageUrl = `/character/${name}`;
  }

  return buildFlowPackage({
    concept,
    draftId,
    characterImageUrl,
    product,
    productImages,
    redact,
    reelsDir: path.join(process.cwd(), "public", "reels"),
    format,
    slideTextMode,
  });
}
