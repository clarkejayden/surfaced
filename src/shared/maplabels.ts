/**
 * Where each pin's name goes on the competitor map: right of the pin if
 * there's room, else left, above or below; nowhere if all four would overlap a
 * label or pin already placed (or run off the map). Pins are taken in priority
 * order (yours, then AI's picks, then nearby), so the names that matter win.
 */
export type Side = "right" | "left" | "above" | "below";

export interface LabelPin {
  id: string;
  /** The pin's centre, in pixels from the map's top left. */
  x: number;
  y: number;
  /** The label's size and the pin's diameter, in pixels. */
  w: number;
  h: number;
  dot: number;
  /** A pin that matters less (nearby only): its dot doesn't stop other pins' labels, which may cover it. */
  soft?: boolean;
  /** Always named (the place AI picks most): when no side is free, the side that covers least. */
  must?: boolean;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** A soft pin's dot: only soft pins' labels have to keep off it. */
  soft?: boolean;
}

const GAP = 4;
const SIDES = ["right", "left", "above", "below"] as const;
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The box a label takes on each side of its pin. */
function boxFor(p: LabelPin, side: Side): Box {
  const r = p.dot / 2 + GAP;
  if (side === "right") return { x: p.x + r, y: p.y - p.h / 2, w: p.w, h: p.h };
  if (side === "left") return { x: p.x - r - p.w, y: p.y - p.h / 2, w: p.w, h: p.h };
  if (side === "above") return { x: p.x - p.w / 2, y: p.y - r - p.h, w: p.w, h: p.h };
  return { x: p.x - p.w / 2, y: p.y + r, w: p.w, h: p.h };
}

/** A label's width for its text, at the map's 11px label size (a close guess, not a measurement). */
export const labelWidth = (text: string, bold = false) => Math.ceil(text.length * (bold ? 6.8 : 6.2) + 16);

/**
 * Sides for as many pins as fit, at most `max`, in the order given. `avoid`
 * is space already taken (the map's key, its credit line).
 */
export function placeLabels(pins: LabelPin[], width: number, height: number, max = Infinity, avoid: Box[] = []): Map<string, Side> {
  const taken: Box[] = [...avoid, ...pins.map((p) => ({ x: p.x - p.dot / 2, y: p.y - p.dot / 2, w: p.dot, h: p.dot, soft: p.soft }))];
  const out = new Map<string, Side>();
  for (const p of pins) {
    if (out.size >= max && !p.must) continue;
    // A pin's own dot doesn't block its label.
    const mine = (t: Box) => t.x === p.x - p.dot / 2 && t.y === p.y - p.dot / 2;
    const blocking = (b: Box) => taken.filter((t) => !mine(t) && !(t.soft && !p.soft) && overlaps(b, t)).length;
    const inside = (b: Box) => b.x >= GAP && b.y >= GAP && b.x + b.w <= width - GAP && b.y + b.h <= height - GAP;
    let chosen: Side | undefined;
    for (const side of SIDES) {
      const b = boxFor(p, side);
      if (inside(b) && blocking(b) === 0) {
        chosen = side;
        break;
      }
    }
    // Must be named: the side inside the map that covers the fewest things (any side if none is inside).
    if (!chosen && p.must) {
      const ranked = SIDES.map((side) => ({ side, b: boxFor(p, side) })).sort((a, b) => Number(inside(b.b)) - Number(inside(a.b)) || blocking(a.b) - blocking(b.b));
      chosen = ranked[0]!.side;
    }
    if (chosen) {
      out.set(p.id, chosen);
      taken.push(boxFor(p, chosen));
    }
  }
  return out;
}
