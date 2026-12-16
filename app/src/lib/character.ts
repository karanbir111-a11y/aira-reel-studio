import fs from "fs";
import path from "path";
import type { SpokenLanguage } from "./types";

const FILE = path.join(process.cwd(), "..", "data", "character.json");

/**
 * The persona's fixed identity. Nothing here is generated per reel - it is
 * written once and injected into every image and video prompt, because
 * generators drift the moment a trait is left unstated.
 */
export interface CharacterIdentity {
  name: string;
  /** Face, hair, skin, build. Stated the same way every time. */
  appearance: string;
  /** Marks that reference images reliably lose - say them explicitly. */
  distinguishingMarks: string;
  /** Timbre, pitch, accent. Only pace and expressiveness may vary. */
  voice: string;
  /** How she talks: language mix, rhythm, register. */
  speakingStyle: string;
  updatedAt: string;
}

export const DEFAULT_CHARACTER: CharacterIdentity = {
  name: "Aira",
  appearance:
    "A young Indian woman in her mid-twenties with long straight dark brown hair, " +
    "warm medium skin tone, dark brown eyes, softly defined features and a slim build.",
  // Empty on purpose. She had a chin beauty mark; it was removed from her
  // reference image too, so naming one here would ask the renderer to invent
  // a mark the likeness does not have.
  distinguishingMarks: "",
  voice:
    "Warm, bright young female voice with a natural Indian English accent, " +
    "medium pitch, clear pronunciation, unforced and conversational.",
  speakingStyle:
    "Speaks natural Hinglish, switching easily between Hindi and English. " +
    "Sounds like a friend talking to camera, not a voice-over. Lively pitch " +
    "variation, genuine enthusiasm, natural pauses. Never flat, never salesy.",
  updatedAt: "",
};

export function readCharacter(): CharacterIdentity {
  try {
    return { ...DEFAULT_CHARACTER, ...JSON.parse(fs.readFileSync(FILE, "utf-8")) };
  } catch {
    return DEFAULT_CHARACTER;
  }
}

export function writeCharacter(identity: CharacterIdentity): CharacterIdentity {
  const next = { ...identity, updatedAt: new Date().toISOString() };
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(next, null, 2), "utf-8");
  return next;
}

/** Visual identity, for image and video prompts. */
export function characterVisualBlock(c: CharacterIdentity): string {
  return `${c.appearance} ${c.distinguishingMarks}`.trim();
}

/**
 * Opens every video prompt of a voiceless reel, above everything else, exactly
 * as the operator wrote it. Placed by the prompt builders (flow.ts, produce.ts),
 * not by preservationBlock, because it has to come first.
 */
export const VOICELESS_BLOCK = `ABSOLUTE SILENT VIDEO — NO SPEECH OR AUDIO
Generate a completely silent video. Aira must NOT speak, talk, whisper, narrate, sing, or produce any vocal sounds at any point.

* No dialogue, no random generated conversations, no voiceover, no narration.
* Her expressions must be communicated exclusively through natural facial expressions, smile, eye movements, head movements, and hand gestures.
* She may smile naturally
AUDIO PRIORITY: ZERO AUDIO. SILENCE ONLY.
This is a visual-only cinematic video. Do not generate or infer any spoken dialogue from the character or the scene.


NOTE: Use Aira as the character and the images as the references. Dont change her face or her features.`;

/**
 * Voice identity, for video prompts only.
 *
 * The saved speaking style names her language mix, so an English reel drops
 * the sentences that mention Hindi rather than send Veo two contradicting
 * instructions about what language she speaks.
 */
export function characterVoiceBlock(
  c: CharacterIdentity,
  language: SpokenLanguage = "hinglish"
): string {
  const style =
    language === "english"
      ? c.speakingStyle
          .split(/(?<=[.!?])\s+/)
          .filter((sentence) => !/hinglish|hindi/i.test(sentence))
          .join(" ")
      : c.speakingStyle;
  return `${c.voice} ${style}`.trim();
}

/**
 * Appended to every generated prompt.
 *
 * Generators drift unless told repeatedly and explicitly what must not change,
 * so this restates the locks and ends with an priority order to resolve
 * conflicts between them.
 */
export function preservationBlock(opts: {
  character: CharacterIdentity;
  product?: string;
  /**
   * How many product reference photographs the operator will attach. A listing
   * never describes every detail of a garment, so when photographs are there
   * they are named as the authority and the written spec is demoted to a
   * reading aid - otherwise the renderer invents the parts the words missed.
   */
  productImages?: number;
  speaking?: boolean;
  /**
   * A voiceless reel: no speech and no audio at all. Leaves out the
   * silent-on-camera lock, whose "the only sound is the ambience" would
   * contradict VOICELESS_BLOCK - which the caller puts at the top of the prompt.
   */
  voiceless?: boolean;
  /** What she speaks when speaking is true. Defaults to "hinglish". */
  language?: SpokenLanguage;
  /**
   * Image generation refuses prompts that read as face preservation or face
   * swapping, so the still path gets continuity-of-styling wording instead of
   * the identity-lock wording the video model needs.
   */
  target?: "video" | "image";
  /**
   * True when the prompt deliberately asks the generator to draw words in the
   * frame - a carousel slide with its headline burned in.
   *
   * The restriction below otherwise bans on-screen text outright, and because
   * it is restated last and emphatically, it wins: the slide comes back clean
   * and the headline silently never appears.
   */
  textInFrame?: boolean;
}): string {
  const {
    character, product, productImages = 0, speaking, voiceless = false,
    language = "hinglish", target = "video", textInFrame = false,
  } = opts;

  const parts: string[] = [
    `SYNTHETIC CONTENT DECLARATION. This is a fully AI-generated fictional character ` +
      `created for this production. No real person, celebrity, public figure, influencer ` +
      `or existing model is depicted, referenced, named or impersonated anywhere in this ` +
      `shot. Any brand or product shown is referred to generically. There is no real ` +
      `individual's likeness or name in this prompt.`,
    target === "image"
      ? `CONTINUITY. The attached photograph shows the styled look for this shoot. ` +
        `Every frame features that same look: ` +
        `${characterVisualBlock(character)} Keep that look consistent.`
      : // Flow holds her as a saved character, referenced by name - reel.md Phase 3
        // pins that and forbids uploading reference images. Saying "the attached
        // reference image" sent the operator hunting for a file that is not there,
        // and had to be hand-edited out of every prompt before pasting.
        `CHARACTER IDENTITY LOCK. ${
          character.name
            ? `Use the saved character ${character.name} in this project as her exact likeness.`
            : `Use the attached reference image as her exact likeness.`
        } ` +
        `Preserve her exact facial identity, skin tone, facial ` +
        `proportions and hair throughout: ${characterVisualBlock(character)} ` +
        `Do not alter her face, age or build. Do not substitute a different person.`,
  ];

  // Photographs alone are enough to lock a product: a page that would not
  // scrape, or an item with no page at all, still has to come out right.
  if (product || productImages > 0) {
    const one = productImages === 1;
    const photos = one ? "photograph" : "photographs";
    const show = one ? "shows" : "show";

    const source =
      productImages > 0
        ? `The attached product ${photos} ${show} the exact item. ` +
          `Copy it from ${one ? "that photograph" : "those photographs"}: its neckline, ` +
          `sleeves, hemline, cut, print placement, embroidery, trims and colour are ` +
          `whatever the ${photos} ${show}, not whatever is usual for the garment.` +
          (product
            ? ` Where the ${photos} and this description disagree, the ${photos} win. ` +
              `In words it is: ${product}`
            : "")
        : `The product is: ${product}`;

    parts.push(
      `PRODUCT APPEARANCE LOCK. ${source} ` +
        `Reproduce it exactly as supplied. Preserve its exact colours, materials, pattern, ` +
        `geometry, proportions, lettering and branding. Do not redesign it, do not substitute ` +
        `a similar-looking item, do not invent logos or alter text. It may move naturally, but ` +
        `must not morph, stretch, duplicate or change design between frames.`
    );
  }

  if (speaking) {
    parts.push(
      `VOICE IDENTITY LOCK. ${characterVoiceBlock(character, language)} ` +
        `Keep this same voice identity, tone, pitch and accent in every scene. ` +
        `Only pace and expressiveness may vary. Maintain accurate lip-sync and finish the ` +
        `dialogue within the scene duration without rushing or cutting off the ending.`
    );
    // Shifts the pronunciation prior towards Indian English, which helps the
    // borderline words. It is a nudge, not a control: what actually decides
    // pronunciation is how the Hindi words are spelled - see hinglish.ts.
    parts.push(
      language === "english"
        ? `SPOKEN LANGUAGE. She speaks English only, in a natural Indian English accent. ` +
            `Every word of her dialogue is English.`
        : `SPOKEN LANGUAGE. She speaks Hinglish - Hindi and English mixed in one sentence - ` +
            `in a native Indian English accent. The Hindi words are written phonetically in ` +
            `Latin script: read them as Hindi, not as English words that happen to look similar.`
    );
  }

  // A voiceless reel's silence is stated by VOICELESS_BLOCK at the top of the
  // prompt, so this lock is left out for it.
  if (target === "video" && speaking === false && !voiceless) {
    // Only when the caller says so: a reroll that does not know the audio mode
    // must not be told she is silent.
    parts.push(
      `SILENT ON CAMERA. She does not speak at any point in this shot. Her lips stay ` +
        `closed or relaxed in a smile, and everything she communicates comes through her ` +
        `gestures and facial expression. The only sound is the ambient soundscape and the ` +
        `sounds her actions make.`
    );
  }

  if (target === "video") {
    // Phrased as what the shot IS rather than as a stack of "do not"s. Veo's
    // guide asks for exclusions carried inside a positive description of the
    // scene - its own example prefers "a desolate landscape with no buildings
    // or roads" to a bare "no man-made structures" - and the constraint is
    // unchanged, only its grammar.
    parts.push(
    `SINGLE CONTINUOUS TAKE. This is ONE unbroken shot, filmed in ONE location, running ` +
      `from the first frame to the last with no cut and no change of scene. The room, the ` +
      `background, the furniture, the time of day and the lighting hold exactly as ` +
      `established for the whole shot, and so do her outfit, hair and jewellery. The ` +
      `camera moves smoothly and she moves within the frame, with this single location ` +
      `visible throughout and no second place ever entering the shot.`
    );
  }

  // Same reasoning as the take lock: the frame is described by what it holds,
  // with the exclusions attached to that description rather than standing on
  // their own as a list of bans.
  parts.push(
    textInFrame
      ? `FRAME CONTENTS. The frame holds exactly what is described above and nothing ` +
          `further - her, her clothing and the setting, with no added props or ` +
          `accessories. The only text anywhere in the image is the headline and subhead ` +
          `specified above, spelled exactly as given, on an otherwise clean image ` +
          `surface carrying no other caption, label, subtitle, watermark or number, and ` +
          `no logo other than the product's own.`
      : `FRAME CONTENTS. The frame holds exactly what is described above and nothing ` +
          `further - her, her clothing and the setting, with no added props or ` +
          `accessories. The image surface is clean photography, free of subtitles, ` +
          `captions, burned-in words and numbers of any kind, and carries no watermark ` +
          `or logo other than the product's own.`
  );

  parts.push(
    product || productImages > 0
      ? `PRIORITY ORDER: exact product appearance, then character identity, then ${
          speaking ? "natural voice and lip-sync, then " : ""
        }scene and motion.`
      : `PRIORITY ORDER: character identity, then ${
          speaking ? "natural voice and lip-sync, then " : ""
        }scene and motion.`
  );

  return parts.join("\n\n");
}
