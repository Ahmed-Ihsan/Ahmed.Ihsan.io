/** Where the visitor is on the way: outside, inside level with a piece, or outside again at dawn. */
export interface Moment {
  place: "outside" | "inside";
  /** Outside: 0..1 along the way in or out. Inside: the piece number, with fractions in between. */
  along: number;
  isReturn: boolean;
  /** 0..1, how much of the view the passage between places hides. */
  whiteout: number;
}

export const smoothstep = (low: number, high: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

/** Pieces hold still while they are being read, and the travel happens in between. */
export function settle(position: number): number {
  const whole = Math.floor(position);
  return whole + smoothstep(0.24, 0.76, position - whole);
}

/**
 * Translates scroll into a moment. `scroll` is in screens. The way in takes `wayIn` screens, every
 * piece takes `perPiece`, and the way out takes `wayOut`.
 */
export function momentAt(scroll: number, pieces: number, { wayIn, perPiece, wayOut }: { wayIn: number; perPiece: number; wayOut: number }): Moment {
  const inside = pieces * perPiece;
  if (scroll < wayIn) {
    const along = Math.max(0, scroll) / wayIn;
    return { place: "outside", along, isReturn: false, whiteout: smoothstep(0.8, 1, along) };
  }
  if (scroll < wayIn + inside) {
    const position = (scroll - wayIn) / perPiece - 0.5;
    const enter = 1 - smoothstep(-0.5, -0.24, position), leave = smoothstep(pieces - 0.74, pieces - 0.5, position);
    return { place: "inside", along: settle(position), isReturn: false, whiteout: Math.max(enter, leave) };
  }
  // The last screen of the way out is spent scrolling the stage itself off the page.
  const along = Math.min(1, (scroll - wayIn - inside) / (wayOut - 1));
  return { place: "outside", along, isReturn: true, whiteout: 1 - smoothstep(0, 0.3, along) };
}
