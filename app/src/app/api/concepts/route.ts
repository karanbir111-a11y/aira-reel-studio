import { readConfigs } from "@/lib/csv";
import { generateConcepts, type RenderMode } from "@/lib/claude";
import type { AudioMode, PostFormat, SlideTextMode, SpokenLanguage } from "@/lib/types";
import { scrapeReels } from "@/lib/apify";
import { respellHinglish } from "@/lib/hinglish";
import { uploadVideo, analyzeVideo, analyzeImages, type InlineImage } from "@/lib/gemini";
import fs from "fs";
import path from "path";
import { readBrand, brandBlock } from "@/lib/brand";
import { scrapeProducts, productsBrief } from "@/lib/product";

export const maxDuration = 900;

/**
 * Used when no client brief is selected. A config normally supplies its own
 * analysis instruction; without one, Gemini still needs to be told what to
 * look for, and "describe the video" produces a summary rather than the
 * structural read the concept writer needs.
 */
const DEFAULT_ANALYSIS_INSTRUCTION = `Analyse this Instagram Reel as a piece of craft, so that its
structure can be reused for a different brand.

Cover, in order:
- The hook: the literal first 1-2 seconds, what is said and what is shown.
- The structure: each beat in order, with roughly how long it holds.
- The retention mechanics: what makes a viewer stay past each beat.
- The shooting style: framing, camera movement, lighting, location, pacing, editing rhythm.
- The audio: whether someone speaks to camera, voiceover, or music only, and the tone.
- The call to action, and where it lands.

Describe what is actually there. Do not speculate about performance figures, and do not
recommend changes - this is a read of the reference, not a critique.`;

/**
 * A carousel is read for different craft than a reel. Asking the reel
 * instruction about a set of stills produces answers about "the hook's first
 * two seconds" and camera movement that are not there, so the two formats get
 * their own brief.
 */
const DEFAULT_CAROUSEL_ANALYSIS_INSTRUCTION = `Analyse this Instagram carousel as a piece of craft,
so that its structure can be reused for a different brand.

Cover, in order:
- The cover slide: exactly what it says and shows, and why a scrolling viewer stops on it.
- The slide-by-slide structure: what each slide contributes, in order.
- The text treatment: how much copy per slide, where it sits, the type hierarchy, and how
  the words divide between the slides and the caption.
- The visual treatment: photography or graphic, palette, layout grid, how the slides are
  held together as a set.
- The swipe mechanics: what pulls a viewer from one slide to the next rather than away.
- The save trigger: what makes this worth keeping rather than just liking.
- The call to action, and which slide it lands on.

Describe what is actually there. Do not speculate about performance figures, and do not
recommend changes - this is a read of the reference, not a critique.`;

/** Images go to Gemini inline, so a reference set has to stay request-sized. */
const MAX_SLIDES_PER_REFERENCE = 12;

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
};

/** Instagram's CDN 403s a bare fetch, the same reason the scraper sends a UA. */
async function downloadSlides(urls: string[]): Promise<InlineImage[]> {
  const slides: InlineImage[] = [];
  for (const url of urls) {
    const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA } });
    if (!res.ok) throw new Error(`Slide download failed (${res.status})`);
    slides.push({
      data: Buffer.from(await res.arrayBuffer()),
      mimeType: (res.headers.get("content-type") || "image/jpeg").split(";")[0].trim(),
    });
  }
  return slides;
}

/**
 * Screenshots the operator uploaded, read back off disk. The name is matched
 * rather than sanitised: a path this app did not mint is a bug or an attack,
 * and either way must not reach readFileSync.
 */
function readUploadedSlides(urls: string[]): InlineImage[] {
  const slides: InlineImage[] = [];
  for (const url of urls) {
    const name = /^\/references\/([A-Za-z0-9-]{1,40}\.(?:jpg|png|webp|avif))$/.exec(url)?.[1];
    if (!name) continue;
    const file = path.join(process.cwd(), "public", "references", name);
    if (!fs.existsSync(file)) continue;
    slides.push({
      data: fs.readFileSync(file),
      mimeType: MIME_BY_EXT[name.split(".").pop()!.toLowerCase()] || "image/jpeg",
    });
  }
  return slides;
}

function sse(controller: ReadableStreamDefaultController, data: unknown) {
  controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(data)}\n\n`));
}

/** Accepts a bare handle, @handle, or a full instagram.com/p/... post URL. */
function parseReference(raw: string): { kind: "reel"; url: string } | { kind: "user"; handle: string } {
  const value = raw.trim();
  if (/instagram\.com\/(p|reel|reels)\//i.test(value)) return { kind: "reel", url: value };
  const handle = value
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@/, "")
    .replace(/\/.*$/, "");
  return { kind: "user", handle };
}

export async function POST(request: Request) {
  const body = await request.json();
  const renderMode: RenderMode = body.renderMode === "stills" ? "stills" : "persona";
  const configName: string = body.configName;
  const references: string[] = Array.isArray(body.references)
    ? body.references.map(String).filter((r: string) => r.trim())
    : [];
  const directPrompt: string = (body.prompt || "").trim();
  const productUrls: string[] = Array.isArray(body.productUrls)
    ? body.productUrls.map(String).map((u: string) => u.trim()).filter(Boolean)
    : [];
  const productImages: string[] = Array.isArray(body.productImages)
    ? body.productImages.map(String).filter(Boolean)
    : [];
  /** Uploaded screenshots of a reference carousel, under /references. */
  const referenceImages: string[] = Array.isArray(body.referenceImages)
    ? body.referenceImages.map(String).filter(Boolean)
    : [];
  const targetSeconds: number = Number(body.targetSeconds) || 24;
  // Voiceless unless asked otherwise. An old client that only sends 'speaking'
  // still gets what it meant.
  const audio: AudioMode =
    body.audio === "speaks" || body.audio === "voiceover" || body.audio === "none"
      ? body.audio
      : body.speaking === true
        ? "speaks"
        : "none";
  const language: SpokenLanguage = body.language === "english" ? "english" : "hinglish";
  const format: PostFormat = body.format === "carousel" ? "carousel" : "reel";
  const slideCount: number = Number(body.slideCount) || 6;
  const slideTextMode: SlideTextMode =
    body.slideTextMode === "embedded" ? "embedded" : "separate";

  const stream = new ReadableStream({
    async start(controller) {
      const step = (text: string) => sse(controller, { type: "step", text });

      try {
        // The brief is optional. A named one that cannot be found is still an
        // error though - silently running without it would hand back concepts
        // for the wrong client.
        const config = configName
          ? readConfigs().find((c) => c.configName === configName)
          : undefined;
        if (configName && !config) throw new Error(`Config not found: ${configName}`);

        if (
          references.length === 0 &&
          referenceImages.length === 0 &&
          !directPrompt &&
          productUrls.length === 0 &&
          productImages.length === 0
        ) {
          throw new Error("Add a reference, a direction, or a product");
        }

        let product: string | undefined;
        if (productUrls.length) {
          step(`Reading ${productUrls.length} product page${productUrls.length > 1 ? "s" : ""}`);
          const products = await scrapeProducts(productUrls);
          if (products.length) {
            product = productsBrief(products);
            sse(controller, { type: "products", products });
          }
        }

        // Each reference costs a scrape plus a Gemini video analysis, so they
        // are analysed in sequence with progress rather than silently batched.
        const analyses: string[] = [];
        for (const raw of references) {
          const ref = parseReference(raw);
          let videoUrl = "";
          let label = "";

          if (ref.kind === "user") {
            step(`Scraping @${ref.handle}`);
            const reels = await scrapeReels(ref.handle, 10, 60);
            const usable = reels
              .filter((r) => r.videoUrl && r.timestamp)
              .sort((a, b) => (b.videoPlayCount || 0) - (a.videoPlayCount || 0));
            if (usable.length === 0) throw new Error(`No reels found for @${ref.handle}`);
            videoUrl = usable[0].videoUrl;
            label = `@${ref.handle} (${(usable[0].videoPlayCount || 0).toLocaleString()} views)`;
          } else {
            step(`Fetching ${ref.url}`);
            const posts = await scrapeReels(ref.url, 1, 3650);
            const video = posts.find((r) => r.videoUrl);

            // A carousel comes back from Apify perfectly happily - it just
            // carries slide images instead of a videoUrl, so it is analysed as
            // a set of stills rather than treated as an unreadable link.
            if (!video) {
              const photo = posts.find((r) => (r.images?.length || 0) > 0 || !!r.displayUrl);
              if (!photo) throw new Error(`Could not read that post URL`);

              const slideUrls = (photo.images?.length ? photo.images : [photo.displayUrl!])
                .filter(Boolean)
                .slice(0, MAX_SLIDES_PER_REFERENCE);

              step(`Downloading ${slideUrls.length} slide${slideUrls.length > 1 ? "s" : ""}`);
              const slides = await downloadSlides(slideUrls);

              step(`Analysing carousel ${ref.url}`);
              analyses.push(
                await analyzeImages(
                  slides,
                  config?.analysisInstruction || DEFAULT_CAROUSEL_ANALYSIS_INSTRUCTION,
                  photo.caption
                )
              );
              continue;
            }

            videoUrl = video.videoUrl;
            label = ref.url;
          }

          step(`Downloading ${label}`);
          const res = await fetch(videoUrl);
          if (!res.ok) throw new Error(`Video download failed (${res.status})`);
          const buf = Buffer.from(await res.arrayBuffer());

          step("Uploading to Gemini");
          const file = await uploadVideo(buf, res.headers.get("content-type") || "video/mp4");

          step(`Analysing ${label}`);
          analyses.push(
            await analyzeVideo(
              file.uri,
              file.mimeType,
              config?.analysisInstruction || DEFAULT_ANALYSIS_INSTRUCTION
            )
          );
        }

        // Uploaded screenshots are one reference set, not one per file: they
        // are slides of a single post, and analysing them separately would
        // throw away the running order that is the point of a carousel.
        if (referenceImages.length) {
          const slides = readUploadedSlides(referenceImages).slice(0, MAX_SLIDES_PER_REFERENCE);
          if (!slides.length) throw new Error("Could not read the uploaded reference images");
          step(`Analysing ${slides.length} uploaded slide${slides.length > 1 ? "s" : ""}`);
          analyses.push(
            await analyzeImages(
              slides,
              config?.analysisInstruction || DEFAULT_CAROUSEL_ANALYSIS_INSTRUCTION
            )
          );
        }

        const referenceAnalysis = analyses.length
          ? analyses
              .map((a, i) => (analyses.length > 1 ? `## Reference ${i + 1}\n\n${a}` : a))
              .join("\n\n---\n\n")
          : undefined;

        step(
          format === "carousel"
            ? `Writing a ${slideCount}-slide carousel`
            : "Generating concepts"
        );
        const generation = await generateConcepts({
          brief: config?.newConceptsInstruction,
          referenceAnalysis,
          directPrompt: directPrompt || undefined,
          globalBrand: brandBlock(readBrand()) || undefined,
          product,
          productImageCount: productImages.length,
          renderMode,
          format,
          targetSeconds,
          audio,
          language,
          slideCount,
          slideTextMode,
        });

        // Stamped on so every later step - Flow prompts, revisions, rendering -
        // knows the choice without each route having to be told it again. A
        // voiceless reel is also cleared here in case the model wrote words
        // anyway: a stray line would come back as speech or captions.
        if (format === "reel") {
          generation.concepts = generation.concepts.map((c) => ({
            ...c,
            audio,
            language,
            ...(audio === "none"
              ? {
                  voiceoverScript: "",
                  // No audio at all: a soundscape left here would be read
                  // as one to render.
                  scenes: c.scenes.map((s) => ({
                    ...s, dialogue: "", delivery: "", ambience: "", sfx: "",
                  })),
                }
              : audio === "speaks" && language === "hinglish"
                ? {
                    // Respelled now rather than only when the Flow prompt is
                    // built, so the line on the concept screen is exactly what
                    // the video model is given to say.
                    scenes: c.scenes.map((s) => ({
                      ...s,
                      dialogue: respellHinglish(s.dialogue ?? "").text,
                    })),
                  }
                : {}),
          }));
        }

        sse(controller, {
          type: "done", generation, renderMode, format, configName, productUrls,
        });
      } catch (err) {
        sse(controller, {
          type: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
