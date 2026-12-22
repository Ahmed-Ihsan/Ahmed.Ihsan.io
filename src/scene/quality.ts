export interface Quality {
  /** Upper limit for drawn pixels per CSS pixel. */
  pixelRatio: number;
  samples: number;
  hasBloom: boolean;
  /** Size of the water reflection relative to the picture; 0 leaves only the sky in the water. */
  reflection: number;
  /** Fine stone grain, which needs many texture reads per pixel. */
  hasGrain: boolean;
}

/** From best to lightest. */
export const LEVELS: readonly Quality[] = [
  { pixelRatio: 1.5, samples: 4, hasBloom: true, reflection: 0.6, hasGrain: true },
  { pixelRatio: 1, samples: 4, hasBloom: true, reflection: 0.5, hasGrain: true },
  { pixelRatio: 0.8, samples: 0, hasBloom: true, reflection: 0.35, hasGrain: true },
  { pixelRatio: 0.7, samples: 0, hasBloom: false, reflection: 0, hasGrain: false },
  { pixelRatio: 0.5, samples: 0, hasBloom: false, reflection: 0, hasGrain: false },
];

const SLOW_FRAME_MS = 26;
const FRAMES_TO_JUDGE = 14;
/** Frames this slow need no further proof. */
const HOPELESS_FRAME_MS = 90;
const FRAMES_TO_GIVE_UP = 3;
/** The first frames also compile shaders and upload pictures, so they say nothing about speed. */
const WARM_UP_FRAMES = 2;

/**
 * Watches how long frames take and gives up detail for speed on slow devices.
 * It never steps back up, so the picture does not flicker between two levels.
 */
export class QualityGovernor {
  /** True once even the lightest level is too slow; the scene then only moves with the scroll. */
  isStruggling = false;

  private level: number;
  private lastTime: number | undefined;
  private durations: number[] = [];
  private warmUp = WARM_UP_FRAMES;

  constructor(startLevel: number) {
    this.level = Math.min(startLevel, LEVELS.length - 1);
  }

  get quality(): Quality { return LEVELS[this.level]!; }

  /** Call when a frame was skipped, so the pause is not mistaken for a slow frame. */
  rest(): void { this.lastTime = undefined; }

  /** Call on every drawn frame. Returns true when the level has just changed. */
  record(time: number): boolean {
    if (this.lastTime !== undefined && this.warmUp-- <= 0) this.durations.push(time - this.lastTime);
    this.lastTime = time;
    const isHopeless = this.durations.length >= FRAMES_TO_GIVE_UP && this.durations.every((duration) => duration > HOPELESS_FRAME_MS);
    if (this.durations.length < FRAMES_TO_JUDGE && !isHopeless) return false;
    const median = [...this.durations].sort((a, b) => a - b)[this.durations.length >> 1]!;
    this.durations = [];
    if (median < SLOW_FRAME_MS) return false;
    if (this.level === LEVELS.length - 1) {
      this.isStruggling = true;
      return false;
    }
    // A very slow device should not have to suffer through every level.
    this.level = Math.min(LEVELS.length - 1, this.level + (isHopeless ? LEVELS.length : median > 50 ? 2 : 1));
    this.warmUp = WARM_UP_FRAMES;
    return true;
  }
}

/** Picks where to begin: browsers drawing without a graphics chip start at the lightest level. */
export function startingLevel(rendererName: string, devicePixelRatio: number): number {
  if (/swiftshader|llvmpipe|software|basic render/i.test(rendererName)) return LEVELS.length - 1;
  return devicePixelRatio > 1 ? 0 : 1;
}
