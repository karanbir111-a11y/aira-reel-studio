export interface Config {
  id: string;
  configName: string;
  creatorsCategory: string;
  analysisInstruction: string;
  newConceptsInstruction: string;
}

export interface Creator {
  id: string;
  username: string;
  category: string;
  profilePicUrl: string;
  followers: number;
  reelsCount30d: number;
  avgViews30d: number;
  lastScrapedAt: string;
}

/**
 * What is being published. The two formats share this pipeline up to the
 * concept, then diverge completely: a reel becomes Veo shots that get
 * assembled, a carousel becomes still slides that get posted as they are.
 */
export type PostFormat = "reel" | "carousel";

/**
 * Where a carousel slide's words end up.
 *
 * "embedded" asks the image generator to render the headline inside the frame
 * - one paste per slide, but a wording fix costs a re-render and the type is
 * only as good as the model. "separate" keeps the frame clean and hands the
 * copy over to be overlaid in a design tool, which is editable for free.
 */
export type SlideTextMode = "embedded" | "separate";

/**
 * Where a reel's words come from, if anywhere.
 *
 * "none" is a voiceless reel: no dialogue, no narration, only the clips' own
 * ambience and the music bed. "speaks" has her talk on camera, with Veo
 * generating her voice. "voiceover" lays a narration track over the footage.
 */
export type AudioMode = "none" | "speaks" | "voiceover";

/** The language of whatever is spoken. Ignored when nothing is. */
export type SpokenLanguage = "hinglish" | "english";

/**
 * Concepts and drafts made before AudioMode existed only recorded whether she
 * spoke, and a reel that did not was always narrated.
 */
export function audioModeOf(o: { audio?: AudioMode; speaking?: boolean }): AudioMode {
  return o.audio ?? (o.speaking ? "speaks" : "voiceover");
}

export interface ConceptScene {
  /** Reel only. A carousel slide is not on screen for a fixed time, so it is 0. */
  durationSec: number;
  /**
   * Reel only. Shot size, angle, lens and camera movement, stated on its own.
   *
   * Veo's prompting guide puts cinematography first in its formula and calls
   * it the strongest lever on tone, so it is written as its own field rather
   * than left for visualPrompt to mention in passing or forget.
   *
   * Optional: drafts written before this field still build, they just render
   * without a camera line.
   */
  camera?: string;
  visualPrompt: string;
  dialogue?: string;
  /**
   * Reel only. How the line is delivered - Veo's guide writes delivery into
   * the sentence that carries the quote ("says in a weary voice"), not as a
   * separate direction.
   */
  delivery?: string;
  /**
   * Reel only. The background soundscape, for Veo's "Ambient noise:" line.
   *
   * Not decoration. Veo generates an audio track per clip, and a clip that
   * describes no sound at all is the case where that pass has been seen to
   * fail outright - naming the room tone gives it something to make.
   */
  ambience?: string;
  /** Reel only. Specific diegetic sounds, for Veo's "SFX:" line. */
  sfx?: string;
  /**
   * Carousel only: the large words on this slide. A carousel is read, not
   * watched, so this - not visualPrompt - carries the argument. Empty on reels.
   */
  headline?: string;
  /** Carousel only: the supporting line under the headline. Often empty. */
  body?: string;
}

/**
 * One concept, in either format.
 *
 * Carousels reuse this rather than getting a parallel type: they share the
 * title, hook, caption, hashtags, product lock and character lock, and the
 * only real difference is that 'scenes' are slides. The audio fields below
 * are empty strings on a carousel - see PostFormat.
 */
export interface VideoConcept {
  title: string;
  hook: string;
  /** Reel only. Empty on a carousel, which has no audio. */
  voiceoverScript: string;
  /** Shots on a reel, slides on a carousel. */
  scenes: ConceptScene[];
  caption: string;
  hashtags: string[];
  /** Reel only. Empty on a carousel. */
  musicMood: string;
  /**
   * Reel only. Stamped on by the concepts route from the operator's choice,
   * not written by the model. Absent on concepts made before it existed.
   */
  audio?: AudioMode;
  /** Reel only. Absent on older concepts, which were all Hinglish. */
  language?: SpokenLanguage;
}

export interface ConceptGeneration {
  sufficiency: "sufficient" | "partial" | "insufficient";
  assumptions: string[];
  ambiguities: string[];
  confidence: "low" | "medium" | "high";
  productionRecommended: boolean;
  blockers: string[];
  brandTerms?: string[];
  concepts: VideoConcept[];
  promptVersion: string;
}

export interface Video {
  id: string;
  link: string;
  thumbnail: string;
  creator: string;
  views: number;
  likes: number;
  comments: number;
  analysis: string;
  concepts: VideoConcept[];
  newConcepts: string;
  sufficiency: string;
  confidence: string;
  productionRecommended: boolean;
  blockers: string[];
  assumptions: string[];
  ambiguities: string[];
  promptVersion: string;
  datePosted: string;
  dateAdded: string;
  configName: string;
  starred: boolean;
}

export interface PipelineParams {
  configName: string;
  maxVideos: number;
  topK: number;
  nDays: number;
}

export interface ActiveTask {
  id: string;
  creator: string;
  step: string;
  views?: number;
}

export interface PipelineProgress {
  status: "idle" | "running" | "completed" | "error";
  phase: "scraping" | "analyzing" | "done";
  activeTasks: ActiveTask[];
  creatorsCompleted: number;
  creatorsTotal: number;
  creatorsScraped: number;
  videosAnalyzed: number;
  videosTotal: number;
  errors: string[];
  log: string[];
}

export interface Reel {
  id: string;
  title: string;
  hook: string;
  caption: string;
  hashtags: string[];
  /** Spoken narration - kept so captions can be rebuilt without re-rendering. */
  voiceoverScript: string;
  /** Per-clip prompts, so a single shot can be re-rolled in isolation. */
  scenes: ConceptScene[];
  clips: string[];
  videoUrl: string;
  durationSec: number;
  configName: string;
  renderMode: string;
  format: PostFormat;
  musicUsed: string;
  status: "draft" | "approved" | "posted";
  createdAt: string;
}

/**
 * Always-on brand rules, layered under every per-config brief.
 * Entirely optional - an empty profile changes nothing.
 */
export interface BrandProfile {
  brandName: string;
  about: string;
  audience: string;
  toneRules: string;
  alwaysEnsure: string;
  alwaysAvoid: string;
  updatedAt: string;
}

export interface StoryboardShot {
  index: number;
  prompt: string;
  imageUrl: string;
  approved: boolean;
}

// ---------------------------------------------------------------------------
// Flow hand-off. Declared here rather than in flow.ts so that client pages can
// import the shape without pulling in that module's fs and ffmpeg imports.
// ---------------------------------------------------------------------------

export interface FlowShot {
  index: number;
  /** Present only when a storyboard was built in this app. */
  imageUrl?: string;
  imagePrompt: string;
  /**
   * Reel only. A carousel slide IS the still, so there is nothing to animate
   * and no second Veo call to make - which is the whole cost difference
   * between the two formats.
   */
  videoPrompt?: string;
  /** Readable spelling, for the operator. The prompt carries the spoken one. */
  dialogue: string;
  /** Carousel only: the slide's words, for overlaying or for checking the bake. */
  headline?: string;
  body?: string;
}

export interface FlowPackage {
  /** Decides whether shots carry a videoPrompt and whether assembly applies. */
  format: PostFormat;
  /** Carousel only. Recorded so the run sheet explains the prompts it is showing. */
  slideTextMode?: SlideTextMode;
  characterPrompt: string;
  characterImageUrl: string;
  /**
   * Local URLs of product reference photographs, to attach in Flow beside the
   * character image. Empty when the product is described in words only.
   */
  productImageUrls: string[];
  shots: FlowShot[];
  caption: string;
  hashtags: string[];
  removedTerms: string[];
  /** Hindi words respelled for the speech engine, so the change is reviewable. */
  respellings: { from: string; to: string }[];
  hasStoryboard: boolean;
}

/** Per-shot state an operator accumulates while working through Flow. */
export interface DraftShot {
  /** Ticked by hand once the clip has been rendered and downloaded. */
  rendered: boolean;
  /** Revision notes applied so far, oldest first. */
  revisions: string[];
}

/**
 * A saved reel in progress.
 *
 * Flow has no API, so a reel is rendered by hand over minutes or hours, in
 * another tab, while this app may reload or restart. The prompts therefore
 * cannot live in React state alone: losing them means losing the ability to
 * re-render one shot without regenerating the whole concept.
 */
export interface Draft {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  configName: string;
  /** Kept so a revised shot's prompts can be rebuilt with the same product lock. */
  productUrls: string[];
  /** Local URLs of the product reference photographs, as served from public/. */
  productImages: string[];
  /** Reel only. Ignored on a carousel, which is sized in slides not seconds. */
  targetSeconds: number;
  /** Reel only. A carousel has no audio track at all. True only for "speaks". */
  speaking: boolean;
  /** Reel only. Absent on drafts saved before it existed - see audioModeOf. */
  audio?: AudioMode;
  /** Reel only. Absent on older drafts, which were all Hinglish. */
  language?: SpokenLanguage;
  format: PostFormat;
  /** Carousel only: how many swipes. */
  slideCount: number;
  /** Carousel only. */
  slideTextMode: SlideTextMode;
  concept: VideoConcept;
  flow: FlowPackage;
  /** Keyed by shot index as a string, because JSON object keys are strings. */
  shots: Record<string, DraftShot>;
  notes: string;
}

/** List-view row. Cheap to build, so the index page never parses every concept. */
export interface DraftSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  configName: string;
  shotCount: number;
  renderedCount: number;
  format: PostFormat;
}
