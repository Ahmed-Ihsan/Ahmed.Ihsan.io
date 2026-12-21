/** Sharpness steps, from best to lightest. */
const PIXEL_RATIOS = [1.5, 1, 0.75];
const SLOW_FRAME_MS = 38;
const FRAMES_TO_JUDGE = 12;

/**
 * Watches how long frames take and trades sharpness for speed on slow devices.
 * It never steps back up, so the picture does not flicker between the two.
 */
export class FrameGovernor {
  /** True once even the lightest step is too slow; optional motion should stop. */
  isStruggling = false;

  private readonly deviceRatio: number;
  private step: number;
  private lastTime: number | undefined;
  private durations: number[] = [];

  constructor(deviceRatio: number) {
    this.deviceRatio = deviceRatio;
    this.step = deviceRatio > 1 ? 0 : 1;
  }

  get pixelRatio(): number {
    return Math.min(this.deviceRatio, PIXEL_RATIOS[this.step]!);
  }

  /** Call when a frame was skipped, so the pause is not mistaken for a slow frame. */
  rest(): void {
    this.lastTime = undefined;
  }

  /** Call on every drawn frame. Returns true when the pixel ratio has just changed. */
  record(time: number): boolean {
    if (this.lastTime !== undefined) this.durations.push(time - this.lastTime);
    this.lastTime = time;
    if (this.durations.length < FRAMES_TO_JUDGE) return false;

    const median = [...this.durations].sort((a, b) => a - b)[FRAMES_TO_JUDGE >> 1]!;
    this.durations = [];
    if (median < SLOW_FRAME_MS) return false;
    if (this.step === PIXEL_RATIOS.length - 1) {
      this.isStruggling = true;
      return false;
    }
    this.step += 1;
    return true;
  }
}
