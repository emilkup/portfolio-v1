// The vortex field: a dense grid of monospace cells. Every frame each cell's
// position is rotated around the center by a twist that grows toward the middle
// (fast core, still rim — that gradient is the whirlpool), then the source text
// is sampled at the rotated coordinate. Where a cell lands inside the target
// word's stencil, its character is pulled toward the word so the name condenses
// out of the soup.
//
// Renamed and re-derived from a study of Midjourney Medical's ASCII intro; the
// twist falloff here is our own smoothstep core rather than a raw 1/dist.

import {
  WEIGHT_REGULAR,
  WEIGHT_BOLD,
  type GlyphAtlas,
} from "./glyph-atlas";
import { sampleTrail, type TrailField } from "./trail-field";
import { tempShift } from "./color";

// ---- tuning: swirl dynamics ----
// Each cell is rotated by the SUM of three angles, and the split is the whole
// trick to a vortex that stays alive forever without degrading:
//
//   1. globalAngle — a rigid, whole-field turn (the SAME angle for every cell).
//      Because it is spatially uniform it can grow forever and never aliases:
//      it just orbits the entire pattern, slow as a record.
//   2. shear       — a radial twist (tight core → loose rim) that gives the
//      whirlpool its spiral arms. Its amplitude BREATHES between two bounds and
//      is never larger than them, so the arms settle at a fixed tightness and
//      gently pulse instead of winding ever tighter.
//   3. localSwirl  — extra spin only where the cursor trail is hot (bounded).
//
// The previous build set the shear ∝ elapsed time, so it wound the field into
// sub-pixel spirals that aliased into dense static after ~15s. Bounding the
// *spatially varying* part (shear) while letting only the *uniform* part
// (globalAngle) accumulate is what keeps the distribution beautiful over time.

/** Rigid whole-field rotation (rad/sec). Spatially uniform, so it never aliases. */
export const SWIRL_OMEGA = 0.05;
/** Mean radial-shear amplitude — sets the resting spiral-arm tightness. */
export const SHEAR_BASE = 0.2;
/** How far the shear amplitude breathes above/below the base. */
export const SHEAR_SWING = 0.075;
/** Breathing speed of the shear (rad/sec); a slow ~14s wind-and-unwind. */
export const SHEAR_BREATH = 0.44;
/** Floor on the radius so the very center doesn't spin to infinity. */
export const CORE_FLOOR = 0.1;

// ── draining-whirlpool dynamics ──
// The field doesn't just rotate, it DRAINS: the soup thins toward a calm "eye"
// around the name (so the storm has a throat), it breathes between dense and
// sparse in slow swells (so it has loud and quiet), and a set of rings travels
// inward (so the chaos reads as a current being pulled in, not spinning paper).
// None of this changes the source or the bounded shear, so it can't alias.
/** Slow swell of overall soup density (rad/sec) — ~30s dense↔sparse breath. */
export const DENSITY_BREATH = 0.21;
/** How sparse the field falls at the quiet trough (1 = no thinning). */
export const DENSITY_MIN = 0.5;
/** Radius the soup is fully thinned (the calm eye the name sits in). */
export const EYE_INNER = 0.1;
/** Radius the soup returns to full density beyond the eye. */
export const EYE_OUTER = 0.34;
/** Soup density floor right at the eye (0 = totally clear). */
export const EYE_FLOOR = 0.28;
/** Inward-ring displacement amplitude (half-field units). */
export const DRAIN_AMP = 0.055;
/** Spatial frequency of the inward-travelling rings. */
export const DRAIN_BANDS = 3.0;
/** How fast the rings travel inward (rad/sec). */
export const DRAIN_SPEED = 0.6;
/** How much the calm eye's edge wobbles (organic blob, not a machined circle). */
export const EYE_WOBBLE = 0.075;

// ── embers ── rare, warm twinkles scattered through the soup — the bit of life
// and heat that keeps the vortex from reading as a cold machine. Each cell pulses
// on its own phase; a sharp power curve keeps the flares brief and sparse, so it
// reads as drifting sparks, not a glittering mess.
/** How fast each cell's twinkle cycles (rad/sec). */
export const EMBER_SPEED = 0.85;
/** Peak sharpness — higher = rarer, briefer flares. */
export const EMBER_SHARP = 9;
/** How hot an ember burns at its peak (0..1). */
export const EMBER_STRENGTH = 0.92;

// ── depth ── a SECOND swirl rendered behind the main field: slower (so it
// parallaxes), tighter, dimmer, cooler, and pulled toward the centre — so the
// vortex reads as a well receding into the dark instead of a flat sheet. Kept
// sparse so it stays atmospheric and cheap, and it shows through the gaps in the
// front field, which is exactly where a sense of "down" wants to live.
/** Back layer rotates this fraction as fast as the front (parallax). */
export const DEEP_OMEGA = 0.45;
/** Back-layer shear multiplier (tighter spiral → reads as finer / further off). */
export const DEEP_SHEAR = 1.6;
/** Screen-space shrink of the back layer toward centre (smaller = further). */
export const DEEP_PULL = 0.85;
/** Fraction of cells the back layer fills (sparse = atmospheric). */
export const DEEP_DENSITY = 0.55;

// ── mood ── the whole palette drifts warm↔cool on a very slow cycle (~3.5 min),
// so the piece has "weather" and is never quite the same colour twice. It's a
// temperature tilt on the ink + name, not new geometry, so it can't muddy things.
/** Palette temperature drift speed (rad/sec); ~3.5-minute warm↔cool cycle. */
export const MOOD_SPEED = 0.03;

/** Seconds for the word to fully condense out of the field. Long enough that the
 *  crossfade entrance clearly reads, short enough not to drag on each keystroke. */
export const FORMATION_SEC = 1.8;
/** How wide the letter-body halo is when carving the stencil. */
export const STENCIL_HALO = 4;
/** Sampling stays in [-1,1] so columns map cleanly onto the grid width. */
export const FIELD_EXTENT = 1.0;

const SPACE = " ";

const easeOutQuad = (t: number) => t * (2 - t);
const mix = (a: number, b: number, t: number) => a * (1 - t) + b * t;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * The target word laid out as 5+ rows of ASCII, plus a stencil marking which
 * cells belong to the letter bodies (so the morph knows what to carve).
 */
export interface Target {
  rows: string[];
  stencil: boolean[][];
}

/** Build the body stencil around a word's glyph cells (incl. interior counters). */
export function carveStencil(rows: string[]): boolean[][] {
  const w = Math.max(0, ...rows.map((l) => l.length));
  const h = rows.length;
  const isInk = (y: number, x: number) =>
    y >= 0 && y < h && x >= 0 && x < w && rows[y]?.[x] !== undefined && rows[y]?.[x] !== " ";
  return rows.map((_line, y) => {
    return Array.from({ length: w }, (_u, x) => {
      for (let yy = -1; yy <= 1; yy++) {
        for (let xx = -2; xx <= 2; xx++) {
          if (isInk(y + yy, x + xx)) return true;
        }
      }
      // a cell sitting inside a letter counter (ink on both sides) still belongs
      let left = false;
      let right = false;
      for (let d = 1; d <= STENCIL_HALO + 2; d++) {
        if (isInk(y, x - d)) left = true;
        if (isInk(y, x + d)) right = true;
      }
      return left && right;
    });
  });
}

export function makeTarget(rows: string[]): Target {
  const w = Math.max(0, ...rows.map((l) => l.length));
  const padded = rows.map((l) => l.padEnd(w, " "));
  return { rows: padded, stencil: carveStencil(padded) };
}

/** A reusable cell buffer the composer fills each frame. */
export interface FieldBuffers {
  bounds: Float32Array;
  glyphUvs: Float32Array;
  colors: Float32Array;
}

export function makeBuffers(maxCells: number): FieldBuffers {
  return {
    bounds: new Float32Array(maxCells * 4),
    glyphUvs: new Float32Array(maxCells * 4),
    colors: new Float32Array(maxCells * 4),
  };
}

export interface FieldGrid {
  cols: number;
  rows: number;
  inkSize: number;
  vOffset: number;
  targetX: number;
  targetY: number;
}

/** Per-cell ink color. Flat color, or a gradient sampled across the field. */
// ---- ink: a flowing multi-stop gradient sampled per cell ----
/**
 * How the stops are mapped onto the field:
 *  - "rows":  hue follows the SOURCE row each character was pulled from, so a
 *             letter carries its color as the vortex flings it around — the
 *             rainbow spirals with the swirl instead of sitting still.
 *  - "axis":  the legacy flat screen-space gradient (a fixed sheet the letters
 *             slide across). Kept for the simple look.
 */
export type InkMode = "rows" | "axis";

export interface InkPaint {
  /** Ordered color stops in 0..1 RGB. One stop = flat fill. */
  stops: [number, number, number][];
  /** Gradient axis direction in radians (0 = left→right). Used by "axis" mode. */
  angle: number;
  /** Phase the bands have drifted (animated by the caller). */
  flow: number;
  /** When false, every cell is stops[0]. */
  gradient: boolean;
  /** Which mapping to use (defaults to "rows" when gradient is on). */
  mode: InkMode;
}

// ---- depth layers stacked on top of the base hue ----
/** Max ± hue offset a single cell can drift, in stop-space (so neighbours
 *  shimmer between adjacent colors instead of matching exactly). */
const HUE_DRIFT = 0.12;
/** How fast each cell's drift cycles. */
const HUE_DRIFT_SPEED = 0.6;
/** Brightness floor for the slowest (rim) cells; the fast core reaches 1. */
const SPEED_DIM = 0.7;
/** Flat cool, dim colour for the deep back layer (atmospheric "far" perspective). */
const DEEP_COOL: [number, number, number] = [0.3, 0.43, 0.8];
/** Alpha the deep back layer draws at — faint, so it reads as distant. */
const DEEP_ALPHA = 0.5;

// sample the stop ramp as a closed loop at position t (any real; wrapped to 0..1)
function rampAt(stops: [number, number, number][], t: number): [number, number, number] {
  t = t - Math.floor(t); // 0..1 wrapped
  const seg = t * stops.length;
  const i = Math.floor(seg) % stops.length;
  const j = (i + 1) % stops.length;
  const f = seg - Math.floor(seg);
  const a = stops[i];
  const b = stops[j];
  return [mix(a[0], b[0], f), mix(a[1], b[1], f), mix(a[2], b[2], f)];
}

/** A click shockwave: an expanding ring that displaces the cells it crosses. */
export interface Shock {
  /** Origin in normalized field units (-1..1). */
  x: number;
  y: number;
  /** Seconds since the click (the caller ages this). */
  age: number;
  /** Multiplier for a stronger blast. */
  power?: number;
}

// cursor-trail tuning. The trail is a persistent heat+flow field (see
// trail-field.ts); here we turn a cell's local heat into two layers:
//   1. a directional WAKE — push the cell along the remembered flow direction
//   2. a local SWIRL-UP — add to the cell's twist so hot regions spin faster
// Both scale per cell by heat, so a faint lingering trail keeps nudging and
// churning the soup long after the cursor has gone.
const WAKE_PUSH = 0.16; // max wake displacement at full heat (half-field units)
const SWIRL_GAIN = 2.2; // extra spin multiplier per unit heat
const TRAIL_NOISE = 0.55; // per-cell variation so the wake isn't a uniform slab
const FLARE_GAIN = 3.2; // how hard heat drives the color flare (clamped to 1)

// logo cursor-PROXIMITY scramble. There is no timed decode: instead, a soft
// elliptical field follows the live pointer, and any letter STROKE inside it
// flickers through random ASCII glyphs — the closer the cursor, the more often a
// stroke shows a random glyph instead of its real one. So the letter under the
// cursor spins, neighbours settle, and it re-reacts continuously as you move
// (no enter/leave trigger). The reach is wider in Y because the figlet letters
// are tall and narrow, so one column's worth of X covers a whole letter.
const SPIN_RADIUS_X = 0.08; // horizontal reach of the spin field (≈ one letter)
const SPIN_RADIUS_Y = 0.12; // vertical reach (≈ one word-row, so the two stacked
// words don't both light up — kept a touch taller than wide since letters are tall)
const SPIN_FPS = 24; // glyph changes per second while a stroke spins
// Light, thin glyphs the hover scramble draws from — chosen to match the
// figlet's own stroke weight (slashes, bars, dots) so spinning letters stay
// delicate instead of bloating into fat capitals/digits.
const SCRAMBLE_GLYPHS = "+=-*/\\|<>~^:;.,'_";
// shockwave tuning
const SHOCK_SPEED = 1.35; // ring radius growth per second (field units)
const SHOCK_WIDTH = 0.12; // ring thickness
const SHOCK_PUSH = 0.075; // radial shove at the ring crest
const SHOCK_FADE = 2.1; // exp decay per second
const SHOCK_GLOW_GAIN = 3.6; // how hard the ring crest lights the letters it crosses
const DRIFT_PULSE_SPEED = 1.55; // horizontal travel of the non-radial click pulse
const DRIFT_PULSE_LENGTH = 0.28; // along-flow size of the moving packet
const DRIFT_PULSE_HEIGHT = 0.2; // cross-flow spread
const DRIFT_PULSE_PUSH = 0.16; // forward shove at the packet crest

// deterministic per-cell hash → 0..1 (so a cell's noise is stable frame to frame)
const cellHash = (col: number, row: number) => {
  const n = Math.sin(col * 127.1 + row * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

// Where this cell sits on the color ramp BEFORE the depth layers. "rows" keys
// off the source row (color travels with the letter); "axis" is the old
// screen-space projection.
interface PaintSample {
  /** Final screen position (-1..1), for the legacy axis mode. */
  fx: number;
  fy: number;
  /** Source row this character came from, normalized 0..1 (for "rows"). */
  srcRow: number;
  /** Stable per-cell hash 0..1, for the per-letter hue drift. */
  jitter: number;
  /** Swirl speed at this cell 0..1 (1 = fast core), for speed brightness. */
  speed: number;
  /** Animation phase in seconds, for the drift cycle. */
  time: number;
}

function paintAt(paint: InkPaint, s: PaintSample): [number, number, number] {
  const stops = paint.stops;
  if (!paint.gradient || stops.length < 2) return stops[0];

  // ── base hue position on the ramp ──
  let t: number;
  if (paint.mode === "axis") {
    const ca = Math.cos(paint.angle);
    const sa = Math.sin(paint.angle);
    t = (s.fx * ca + s.fy * sa) * 0.5 + 0.5 + paint.flow;
  } else {
    // rows: each source line maps to a point on the loop, drifting by flow
    t = s.srcRow + paint.flow;
  }

  // ── layer 1: per-letter hue drift — a slow ± wobble unique to each cell, so
  //    neighbours shimmer between adjacent colors instead of matching exactly ──
  t += Math.sin(s.time * HUE_DRIFT_SPEED + s.jitter * Math.PI * 2) * HUE_DRIFT * s.jitter;

  const rgb = rampAt(stops, t);

  // ── layer 2: speed brightness — the fast-spinning core renders full, the slow
  //    rim dims toward SPEED_DIM, so the swirl's energy reads in the color ──
  const bright = mix(SPEED_DIM, 1, s.speed);
  return [rgb[0] * bright, rgb[1] * bright, rgb[2] * bright];
}

function pushCell(
  buf: FieldBuffers,
  atlas: GlyphAtlas,
  glyphSlot: number,
  x: number,
  baseline: number,
  rgb: [number, number, number],
  alpha: number,
  state: { count: number },
) {
  if (alpha <= 0) return;
  const o = state.count * 4;
  const uv = atlas.uvs[glyphSlot];
  buf.bounds[o] = x - atlas.pad;
  buf.bounds[o + 1] = baseline - atlas.baseline;
  buf.bounds[o + 2] = x - atlas.pad + atlas.cellW;
  buf.bounds[o + 3] = baseline - atlas.baseline + atlas.cellH;
  buf.glyphUvs[o] = uv[0];
  buf.glyphUvs[o + 1] = uv[1];
  buf.glyphUvs[o + 2] = uv[2];
  buf.glyphUvs[o + 3] = uv[3];
  buf.colors[o] = rgb[0];
  buf.colors[o + 1] = rgb[1];
  buf.colors[o + 2] = rgb[2];
  buf.colors[o + 3] = alpha;
  state.count++;
}

export interface ComposeArgs {
  grid: FieldGrid;
  atlas: GlyphAtlas;
  buffers: FieldBuffers;
  source: string[];
  target: Target;
  /** ms since the formation (re)started. */
  elapsed: number;
  paint: InkPaint;
  /** Color of the resolved logo word in 0..1 RGB (independent of the swirl ink). */
  logo: [number, number, number];
  /** Glyph index lookup (resolves a character to its atlas slot, per weight). */
  slotOf: (ch: string, weight: number) => number;
  /** Live pointer in screen-norm (-1..1, y-down); drives the per-letter spin
   *  field. Omit when the pointer is off the canvas (the name sits resolved). */
  pointer?: { x: number; y: number };
  /** Persistent cursor trail: drives the directional wake + local swirl-up. */
  trail?: TrailField;
  /** Overall trail intensity multiplier (1 = default). */
  trailStrength?: number;
  /** Color hot trail cells flare toward (0..1 RGB); omit for no color flare. */
  trailFlare?: [number, number, number];
  /** Active click shockwaves (optional). */
  shocks?: Shock[];
  /** Sustained ambient wave distortion, 0..1 (a permanent rippling). */
  turbulence?: number;
  /** Which ambient wave shape to use (defaults to "wavefront"). */
  wavePattern?: WavePattern;
  /** Spatial movement model for the field. */
  motionMode?: FieldMotion;
  /** How the target word enters the field. */
  formationMode?: FormationMode;
}

/**
 * Fill the buffers for this frame and return how many cells were written. The
 * caller uploads `buffers` and issues one instanced draw of `count` quads.
 *
 * The swirl sampling is unchanged from the faithful rebuild; the cursor bend and
 * click shockwaves are applied AFTER, as a positional displacement on each
 * cell's screen position — so the letters physically shove around the pointer
 * and ripple out from a click, rather than the whole field shifting.
 */
// ── ambient wave: a sustained displacement pattern over the whole field. The
// strength is `turbulence` (0..1); the shape is `wavePattern`. ──
export type WavePattern = "wavefront" | "ripples" | "flow" | "cloth";
export type FieldMotion = "vortex" | "drift";
export type FormationMode = "morph" | "static";

const WAVE_AMP = 0.16; // max displacement at turbulence = 1
const WAVE_FREQ = 2.4; // spatial frequency
const WAVE_SPEED = 0.9; // travel speed
const WAVE_DIR = Math.PI * 0.15; // wavefront travel direction (radians)

// cheap value noise (hash-lerp) for the "flow" pattern — smooth, scrolling,
// non-repeating. Not Perlin, but plenty for a soft drift.
const vnoise = (x: number, y: number): number => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const h = (a: number, b: number) => {
    const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = h(xi, yi);
  const b = h(xi + 1, yi);
  const c = h(xi, yi + 1);
  const d = h(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1; // -1..1
};

const wrapSigned = (v: number): number => ((v + 1) % 2 + 2) % 2 - 1;

export function composeField(args: ComposeArgs): number {
  const { grid, atlas, buffers, source, target, elapsed, paint, logo, slotOf, trail, shocks, turbulence, pointer } = args;
  const wavePattern = args.wavePattern ?? "wavefront";
  const motionMode = args.motionMode ?? "vortex";
  const driftMode = motionMode === "drift";
  const trailStrength = args.trailStrength ?? 1;
  const flare = args.trailFlare;
  const { sin, cos, sqrt, floor, round, exp, pow, max, min, PI } = Math;
  const tSec = elapsed * 0.001; // monotonic time (color drift, ambient waves)
  // ── bounded swirl angles (see "swirl dynamics" up top) ──
  // globalAngle accumulates (rigid → safe); shearAmp only breathes (bounded →
  // the arms never wind up into noise the way the old elapsed-scaled twist did).
  const globalAngle = tSec * SWIRL_OMEGA;
  const deepAngle = tSec * SWIRL_OMEGA * DEEP_OMEGA; // back layer turns slower → parallax
  const shearAmp = SHEAR_BASE + SHEAR_SWING * sin(tSec * SHEAR_BREATH);
  // draining dynamics: a slow density swell + the inward-ring travel phase.
  const densityWave = 0.5 + 0.5 * sin(tSec * DENSITY_BREATH);
  // Spend longer in the quiet half of the breath, then refill decisively.
  const globalDensity = DENSITY_MIN + (1 - DENSITY_MIN) * pow(densityWave, 1.55);
  const tDrain = tSec * DRAIN_SPEED;
  const turbOn = !!turbulence && turbulence > 0.001;
  const tWave = tSec * WAVE_SPEED;
  const waveDirX = cos(WAVE_DIR);
  const waveDirY = sin(WAVE_DIR);
  const formation =
    args.formationMode === "static" ? 1 : easeOutQuad(clamp01(tSec / FORMATION_SEC));
  // ── MOOD: a very slow warm↔cool tilt over the whole palette + the name, so the
  // piece drifts through "weather" and never repeats its exact colour. ──
  const mood = sin(tSec * MOOD_SPEED);
  const logoM = tempShift(logo, mood);
  const moodPaint: InkPaint = { ...paint, stops: paint.stops.map((s) => tempShift(s, mood)) };
  // Highlight tracks the (mood-shifted) logo color instead of being hardcoded
  // white: nudge it toward whichever end is "further" so a dark logo gets a soft
  // sheen and a light logo a faint lift — never a white wash that breaks on light bgs.
  const lum = 0.299 * logoM[0] + 0.587 * logoM[1] + 0.114 * logoM[2];
  const hi: [number, number, number] = lum < 0.5
    ? [mix(logoM[0], 1, 0.5), mix(logoM[1], 1, 0.5), mix(logoM[2], 1, 0.5)] // lighten dark logo
    : [mix(logoM[0], 0, 0.35), mix(logoM[1], 0, 0.35), mix(logoM[2], 0, 0.35)]; // darken light logo
  const lines = source;
  const tw = target.rows;
  const tWidth = tw[0]?.length ?? 0;
  const state = { count: 0 };

  const trailOn = !!trail;
  const ts = { heat: 0, fx: 0, fy: 0 }; // reused per-cell trail sample
  const shockOn = !!shocks && shocks.length > 0;
  // logo proximity spin: the live pointer (if any) drives a soft elliptical
  // field; letter strokes inside it flicker. spinFrame ticks the glyph reel.
  const spinOn = !!pointer;
  const lpx = pointer?.x ?? 0;
  const lpy = pointer?.y ?? 0;
  const spinFrame = floor(tSec * SPIN_FPS); // which reel "tick" we're on
  // px per normalized HALF-unit, per axis (the canvas is not square, so x and y
  // get their own scale or the push would skew on one axis).
  const halfW = (grid.cols * atlas.advance) / 2;
  const halfH = (grid.rows * grid.inkSize) / 2;
  // Aspect-correct the RADIAL fields (shear falloff, eye, drain, core glow) so
  // the vortex stays CIRCULAR on screen instead of stretching into a wide oval
  // on a big/wide monitor. Normalise both axes to the shorter screen dimension.
  const fieldAspect = halfW / halfH;
  const ax2 = fieldAspect >= 1 ? fieldAspect * fieldAspect : 1;
  const ay2 = fieldAspect < 1 ? 1 / (fieldAspect * fieldAspect) : 1;

  for (let row = 0; row < grid.rows; row++) {
    const y = (1 - (row * 2) / grid.rows) * FIELD_EXTENT;
    const baseline = grid.vOffset + row * grid.inkSize;
    // screen-normalized y (-1..1, y-down) for displacement math
    const sny = (row + 0.5) / grid.rows * 2 - 1;
    for (let col = 0; col < grid.cols; col++) {
      const x = ((col * 2) / grid.cols - 1) * FIELD_EXTENT;
      const snx = (col + 0.5) / grid.cols * 2 - 1; // screen-normalized x (y-down)
      const dist = sqrt(x * x * ax2 + y * y * ay2); // aspect-corrected → circular

      // Sample the persistent cursor trail once (heat + remembered flow). The
      // heat locally spins the whirlpool up so a touched region keeps churning.
      let heat = 0;
      if (trailOn) {
        sampleTrail(trail!, snx, sny, ts);
        heat = ts.heat;
      }
      let rx: number;
      let ry: number;
      if (driftMode) {
        const crosswind =
          sin(y * 4.1 - tSec * 0.13) * 0.045 +
          vnoise(x * 1.45 + tSec * 0.035, y * 1.8) * 0.025;
        const verticalSlip =
          sin(x * 2.6 + tSec * 0.11) * 0.028 +
          vnoise(x * 1.1, y * 1.4 - tSec * 0.025) * 0.018;
        rx = wrapSigned(x + tSec * 0.025 + crosswind);
        ry = wrapSigned(y + verticalSlip);
      } else {
        // shear: the spiral-arm twist (bounded amplitude / floored radius), with a
        // local swirl-up where the trail is hot. globalAngle is added on top as a
        // rigid turn — so the whole field rotates but the arms never wind to noise.
        const shear =
          (shearAmp / max(CORE_FLOOR, dist)) *
          (1 + SWIRL_GAIN * heat * trailStrength);
        const twist = globalAngle + shear;
        const s = sin(twist);
        const cse = cos(twist);
        rx = x * cse + y * s;
        ry = x * s - y * cse;
      }

      // Sample the source: rows cycle through the prompt lines; the column
      // indexes DIRECTLY into the line so where a line runs out the cell is
      // blank — that ragged edge is what keeps the field open and airy.
      const sampleCol = floor(((rx + 1) / 2) * grid.cols);
      const sampleRow = floor(((ry + 1) / 2) * grid.rows);
      const srcLine = lines[((sampleRow % lines.length) + lines.length) % lines.length] ?? "";
      let ch = sampleCol >= 0 && sampleCol < srcLine.length ? srcLine[sampleCol] ?? SPACE : SPACE;

      // The name reads by NEGATIVE space: inside the logo footprint (the
      // stencil) the soup is cleared so letters never show through the word, and
      // the figlet's own glyph cells morph from the soup char toward the target
      // char as the formation ramps in (the entrance).
      let resolved = SPACE;
      let flapping = false; // this LETTER-stroke cell is mid-scramble (rigid + bold)
      const tx = col - grid.targetX;
      const ty = row - grid.targetY;
      const inTarget = tx >= 0 && tx < tWidth && ty >= 0 && ty < tw.length;
      // The whole logo footprint (every stencil cell, not just glyph cells) is
      // held rigid: no displacement reaches it, so the name never warps while the
      // soup around it bends, shocks and churns.
      const inLogo = inTarget && !!target.stencil[ty]?.[tx];
      if (inLogo) {
        const wordChar = tw[ty][tx];
        if (wordChar && wordChar !== " ") {
          // ── cursor-PROXIMITY scramble, confined to the LETTER STROKES: a soft
          // elliptical field around the live pointer. `prox` is 1 at the cursor
          // and 0 at the field edge; a stroke shows a random glyph this tick with
          // probability `prox` (a per-cell, per-tick coin flip). So the letter
          // under the cursor spins hard, ones at the edge flicker now and then,
          // and far ones sit still — and it keeps reacting as the cursor moves. ──
          if (spinOn && formation > 0.999) {
            const ex = (snx - lpx) / SPIN_RADIUS_X;
            const ey = (sny - lpy) / SPIN_RADIUS_Y;
            const prox = 1 - (ex * ex + ey * ey); // >0 inside the ellipse
            if (prox > 0 && cellHash(tx * 1.7 + spinFrame * 13.1, ty * 1.3 - spinFrame * 7.3) < prox) {
              flapping = true;
              // pick from the LIGHT glyph set (thin strokes only) so a spinning
              // letter keeps the figlet's delicate weight instead of bloating
              // into fat capitals/digits.
              ch = SCRAMBLE_GLYPHS[floor(cellHash(tx + spinFrame * 5.7, ty - spinFrame * 9.3) * SCRAMBLE_GLYPHS.length)];
              resolved = ch;
            }
          }
          if (!flapping) {
            ch = String.fromCharCode(
              round(mix(ch.charCodeAt(0), wordChar.charCodeAt(0), formation)),
            );
            resolved = ch;
          }
        } else if (formation > 0.5) {
          ch = SPACE; // counter / halo cell clears once the word has formed
        }
      }
      const rigid = inLogo || flapping; // held rigid against displacement

      // ── DEPTH: a sparse, dim, slower-rotating swirl drawn BEHIND this cell, so
      // the vortex recedes into a dark well rather than sitting on a flat sheet.
      // Pushed BEFORE the front glyph (so it layers underneath) and BEFORE the
      // blank-skip below, so it also fills the front field's gaps — which is
      // exactly where the sense of "down" lives. Sparse + cool + shrunk = far.
      if (!inLogo && cellHash(col * 2.3 - 7, row * 1.9 + 3) < DEEP_DENSITY) {
        let dCol: number;
        let dRow: number;
        if (driftMode) {
          const dRx = wrapSigned(
            x + tSec * 0.012 + sin(y * 2.8 - tSec * 0.07) * 0.032,
          );
          const dRy = wrapSigned(y + sin(x * 1.9 + tSec * 0.06) * 0.018);
          dCol = floor(((dRx + 1) / 2) * grid.cols);
          dRow = floor(((dRy + 1) / 2) * grid.rows);
        } else {
          const dTwist = deepAngle + (shearAmp * DEEP_SHEAR) / max(CORE_FLOOR, dist);
          const dS = sin(dTwist);
          const dC = cos(dTwist);
          dCol = floor(((x * dC + y * dS + 1) / 2) * grid.cols);
          dRow = floor(((x * dS - y * dC + 1) / 2) * grid.rows);
        }
        const dLine = lines[((dRow % lines.length) + lines.length) % lines.length] ?? "";
        const dch = dCol >= 0 && dCol < dLine.length ? dLine[dCol] ?? SPACE : SPACE;
        if (dch !== SPACE) {
          const cyPx = grid.vOffset + halfH;
          const dpx = driftMode
            ? col * atlas.advance + sin(sny * 2.7 + tSec * 0.1) * atlas.advance
            : halfW + (col * atlas.advance - halfW) * DEEP_PULL;
          const dby = driftMode
            ? baseline + sin(snx * 2.1 - tSec * 0.08) * atlas.inkSize * 0.35
            : cyPx + (baseline - cyPx) * DEEP_PULL;
          pushCell(buffers, atlas, slotOf(dch, WEIGHT_REGULAR), dpx, dby, DEEP_COOL, DEEP_ALPHA, state);
        }
      }

      if (ch === SPACE && resolved === SPACE) continue;

      // ── positional displacement: cursor wake + click shockwaves ──
      // Worked entirely in SCREEN-normalized space (-1..1, y-down) so the trail /
      // click coordinates line up exactly with where the letters are.
      let dx = 0;
      let dy = 0;
      let shockGlow = 0; // sum of shock-ring crests over this cell → a light pulse
      // Directional WAKE: push the cell along the trail's remembered flow,
      // scaled by heat, with per-cell noise so it isn't a uniform slab. Because
      // the trail lingers, this keeps nudging long after the cursor has left.
      if (trailOn && !rigid && heat > 0.001) {
        const noise = 1 + (cellHash(col, row) - 0.5) * TRAIL_NOISE;
        const push = WAKE_PUSH * heat * trailStrength * noise;
        dx += ts.fx * push;
        dy += ts.fy * push;
        if (!driftMode) {
          dx += -ts.fy * push * 0.5;
          dy += ts.fx * push * 0.5;
        }
      }
      if (shockOn) {
        for (let k = 0; k < shocks!.length; k++) {
          const sh = shocks![k];
          const ox = snx - sh.x;
          const oy = sny - sh.y;
          if (driftMode) {
            // A click launches a compact signal packet with the field's lateral
            // flow. It reads as a directional glitch, never a ring or a burst
            // radiating from the name.
            const along = (ox - sh.age * DRIFT_PULSE_SPEED) / DRIFT_PULSE_LENGTH;
            const across = (oy - ox * 0.12) / DRIFT_PULSE_HEIGHT;
            const head = exp(-(along * along + across * across));
            const wake =
              along < 0 && along > -2.8
                ? (1 + along / 2.8) * 0.28 * exp(-(across * across) * 1.25)
                : 0;
            const crest = (head + wake) * exp(-sh.age * SHOCK_FADE * 0.62);
            if (crest > 0.002) {
              const push = DRIFT_PULSE_PUSH * (sh.power ?? 1) * crest;
              if (!rigid) {
                dx += push;
                dy += sin(across * PI) * push * 0.22;
              }
              shockGlow += crest * (sh.power ?? 1);
            }
            continue;
          }
          if (rigid) continue;
          const r = sqrt(ox * ox + oy * oy);
          const ringR = sh.age * SHOCK_SPEED;
          const d = (r - ringR) / SHOCK_WIDTH;
          const crest = exp(-d * d) * exp(-sh.age * SHOCK_FADE);
          if (crest > 0.002) {
            const inv = 1 / max(0.0001, r);
            const push = SHOCK_PUSH * (sh.power ?? 1) * crest;
            dx += ox * inv * push;
            dy += oy * inv * push;
            shockGlow += crest * (sh.power ?? 1); // ring crest lights the letters
          }
        }
      }
      if (turbOn && !rigid) {
        const a = WAVE_AMP * turbulence!;
        if (wavePattern === "wavefront") {
          // a directional crest sweeps across the field; cells lift along the
          // travel direction as the front passes (water / flag)
          const phase = (snx * waveDirX + sny * waveDirY) * WAVE_FREQ * PI - tWave * PI;
          const w = sin(phase);
          dx += a * w * waveDirX;
          dy += a * w * waveDirY;
        } else if (wavePattern === "ripples") {
          // endless concentric rings radiating from the center (pond breathing)
          const r = sqrt(snx * snx + sny * sny);
          const w = sin(r * WAVE_FREQ * PI * 1.6 - tWave * PI);
          const inv = 1 / max(0.08, r);
          dx += a * w * snx * inv;
          dy += a * w * sny * inv;
        } else if (wavePattern === "flow") {
          // drift each cell along a scrolling noise field (ink / smoke)
          const nx = vnoise(snx * 1.6 + tWave * 0.4, sny * 1.6);
          const ny = vnoise(sny * 1.6 - tWave * 0.4 + 7.3, snx * 1.6 + 3.1);
          dx += a * 1.4 * nx;
          dy += a * 1.4 * ny;
        } else {
          // cloth: columns sway side-to-side, phase increasing down the rows, so
          // the field ripples like a banner in a breeze
          dx += a * 1.3 * sin(sny * WAVE_FREQ * PI * 0.9 + tWave * PI * 1.2);
          dy += a * 0.35 * sin(snx * WAVE_FREQ * PI + tWave * PI);
        }
      }
      if (driftMode && !rigid) {
        dx += sin(sny * 2.4 + tSec * 0.22) * 0.012;
        dy += sin(snx * 3.1 - tSec * 0.16) * 0.006;
      } else if (!rigid) {
        // ── DRAIN: concentric rings of pull that travel inward, so the soup reads
        // as a current being sucked toward the eye rather than spinning in place. ──
        const rn = sqrt(snx * snx * ax2 + sny * sny * ay2); // aspect-corrected
        const ring = sin(rn * DRAIN_BANDS * PI - tDrain * PI); // crests move inward
        const invd = 1 / max(0.05, rn);
        const pull = DRAIN_AMP * ring;
        dx += -snx * invd * pull;
        dy += -sny * invd * pull;
      }
      const px = col * atlas.advance + dx * halfW;
      const by = baseline + dy * halfH;
      const fx = (col * 2) / grid.cols - 1;
      const fy = 1 - (row * 2) / grid.rows;
      // color by the SOURCE row (so it travels with the letter), shimmered by a
      // per-cell drift and brightened by how fast this cell is spinning.
      const srcRow = floor(((ry + 1) / 2) * grid.rows);
      const rgb = paintAt(moodPaint, {
        fx,
        fy,
        srcRow: (((srcRow % grid.rows) + grid.rows) % grid.rows) / grid.rows,
        jitter: cellHash(col, row),
        speed: driftMode ? 0.45 : clamp01(1 - dist),
        time: tSec,
      });
      // COLOR FLARE: hot trail cells glow toward the flare color, so dragging
      // lights up a visible, lingering path (the trail reads as light + heat).
      let cellRgb = rgb;
      let cellAlpha = rigid ? 1 : 0.78;
      // DENSITY: soup thins toward the calm eye (so the name sits in the throat
      // of the storm) and breathes dense↔sparse over time. A cell fades as the
      // smoothly-waving local density drops below its STABLE per-cell threshold,
      // so the field thins and re-fills without per-frame flicker.
      if (!rigid) {
        let density: number;
        if (driftMode) {
          const veil =
            0.72 +
            (0.5 +
              0.5 *
                vnoise(
                  snx * 1.25 + tSec * 0.025,
                  sny * 1.7 - tSec * 0.018,
                )) *
              0.28;
          density = globalDensity * veil;
        } else {
          // wobble the eye edge with a slow 2D noise so the calm is an organic,
          // churning blob rather than a machined circle.
          const wob =
            vnoise(snx * 2.2 + tSec * 0.12, sny * 2.2 - tSec * 0.08) * EYE_WOBBLE;
          const e = clamp01((dist + wob - EYE_INNER) / (EYE_OUTER - EYE_INNER));
          const eyeDensity = mix(EYE_FLOOR, 1, e * e * (3 - 2 * e)); // smoothstep
          density = globalDensity * eyeDensity;
        }
        const keep = clamp01((density - cellHash(col, row) * 0.92) * 6 + 0.6);
        cellAlpha *= keep;
      }
      if (flare && heat > 0.001 && !rigid) {
        const t = clamp01(heat * FLARE_GAIN * trailStrength);
        cellRgb = [mix(rgb[0], flare[0], t), mix(rgb[1], flare[1], t), mix(rgb[2], flare[2], t)];
      }
      // SHOCK PULSE: a click sends an expanding ring through the field; where its
      // crest crosses a cell the letter flares bright and opaque, so the click
      // reads as a luminous pulse rippling out through the vortex.
      if (shockGlow > 0.001) {
        const g = clamp01(shockGlow * SHOCK_GLOW_GAIN);
        const pulse = flare ?? hi;
        cellRgb = [
          mix(cellRgb[0], min(1, pulse[0] + 0.5), g),
          mix(cellRgb[1], min(1, pulse[1] + 0.5), g),
          mix(cellRgb[2], min(1, pulse[2] + 0.5), g),
        ];
        cellAlpha = mix(cellAlpha, 1, g);
      }
      // EMBERS: each soup cell twinkles on its own phase; a sharp curve keeps the
      // flares rare and brief, so warm sparks drift through the field — the bit of
      // life that warms the machine. They shine through even where soup has thinned.
      if (!rigid) {
        const ev = sin(tSec * EMBER_SPEED + cellHash(col * 1.3 + 11, row * 2.7 - 5) * 6.2831853);
        if (ev > 0) {
          const ember = pow(ev, EMBER_SHARP) * EMBER_STRENGTH;
          if (ember > 0.01) {
            cellRgb = [mix(cellRgb[0], 1.0, ember), mix(cellRgb[1], 0.86, ember), mix(cellRgb[2], 0.55, ember)];
            cellAlpha = clamp01(cellAlpha + ember * 0.7);
          }
        }
      }
      // Flapping reel cells draw crisp (bold only) so the board reads cleanly;
      // every other cell keeps its swirl-colored regular glyph.
      if (ch !== SPACE && !flapping && cellAlpha > 0.02) {
        pushCell(buffers, atlas, slotOf(ch, WEIGHT_REGULAR), px, by, cellRgb, cellAlpha, state);
      }
      if (resolved !== SPACE) {
        if (flapping) {
          // a spinning stroke glows WARM (toward the trail-flare gold) so the
          // whirring letters read hot and distinct against the cool swirl, then
          // cool back to the white name as each one locks.
          const warm = flare ?? hi;
          pushCell(buffers, atlas, slotOf(resolved, WEIGHT_BOLD), px, by, warm, 1, state);
        } else {
          // the forming/locked letter fades in in the LOGO color plus a sheen
          // derived from it (not pure white, so light themes still read).
          pushCell(buffers, atlas, slotOf(resolved, WEIGHT_BOLD), px, by, logoM, formation, state);
          pushCell(buffers, atlas, slotOf(resolved, WEIGHT_BOLD), px, by, hi, formation * 0.5, state);
        }
      }
    }
  }
  return state.count;
}
