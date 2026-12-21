/** Scene colours. They live in CSS (`--scene-*` in global.css), so the page and the 3D scene always match. */
export interface Palette {
  /** The paper: background, ground and mist. */
  paper: string;
  /** Terraces from the foot of the hills to the peaks. */
  foot: string;
  slope: string;
  peak: string;
  /** Contour lines. */
  line: string;
  quiet: string;
  /** Quiet flows that rest on the dark peaks. */
  quietOnPeak: string;
  alert: string;
  undecided: string;
}

const PROPERTIES: Record<keyof Palette, string> = {
  paper: "--scene-paper",
  foot: "--scene-foot",
  slope: "--scene-slope",
  peak: "--scene-peak",
  line: "--scene-line",
  quiet: "--scene-quiet",
  quietOnPeak: "--scene-quiet-on-peak",
  alert: "--scene-alert",
  undecided: "--scene-undecided",
};

export function readPalette(element: Element): Palette {
  const styles = getComputedStyle(element);
  return Object.fromEntries(
    Object.entries(PROPERTIES).map(([name, property]) => [
      name,
      styles.getPropertyValue(property).trim(),
    ]),
  ) as unknown as Palette;
}
