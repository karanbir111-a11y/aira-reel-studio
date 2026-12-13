/**
 * Single source of truth for cost estimates shown in the UI.
 * Veo dominates everything else by an order of magnitude.
 */
export const RATES = {
  // Omni bills video output tokens at 5,792 tokens per second of 720p.
  omniPerSec720p: 0.10,
  omniPerSec1080p: 0.12,
  geminiImage: 0.04,
  videoAnalysis: 0.20,
  /** A carousel reference is a handful of stills sent inline, not a video
   *  upload and a long multimodal read, so it costs a fraction of one. */
  carouselAnalysis: 0.05,
  conceptGeneration: 0.15,
  voiceover: 0.01,
} as const;

/**
 * Veo 3.1 renders a fixed 8-second clip and will not produce another length -
 * ask it for 5 seconds and it says so and offers 8. Every shot-count, word-budget
 * and cost figure in the app derives from this, so it must match the renderer or
 * concepts get planned for footage that never arrives.
 */
export const SHOT_SECONDS = 8;

export function money(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

/**
 * Cost of turning briefs into concepts - what step 1 commits you to.
 *
 * A reference URL is costed as a video, because until it is scraped there is
 * no telling whether it is a reel or a carousel. That errs high by design:
 * quoting the cheap number and then billing the dear one is the wrong way
 * round to be wrong.
 */
export function estimateConcepts(referenceCount: number, carouselSets = 0): number {
  return (
    referenceCount * RATES.videoAnalysis +
    carouselSets * RATES.carouselAnalysis +
    RATES.conceptGeneration
  );
}

/** One still per shot. The cheap approval gate before any video spend. */
export function estimateStoryboard(shotCount: number): number {
  return shotCount * RATES.geminiImage;
}

export function estimateVideo(shotCount: number, resolution: "720p" | "1080p" = "1080p"): number {
  const perSec = resolution === "1080p" ? RATES.omniPerSec1080p : RATES.omniPerSec720p;
  return shotCount * SHOT_SECONDS * perSec + RATES.voiceover;
}

export function estimateReroll(resolution: "720p" | "1080p" = "1080p"): number {
  return estimateVideo(1, resolution) - RATES.voiceover;
}

/**
 * A carousel is one image per slide and nothing else - no Veo, no voiceover,
 * no assembly. That is the whole economic argument for the format: a 6-slide
 * carousel costs about what a single reel shot costs to re-roll.
 */
export function estimateCarousel(slideCount: number): number {
  return slideCount * RATES.geminiImage;
}

/** Slides a carousel can have. Instagram caps a post at 20. */
export const MAX_SLIDES = 20;
