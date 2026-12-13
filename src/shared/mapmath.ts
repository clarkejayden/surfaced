/**
 * Web Mercator maths for the competitor map: where a place sits on map tiles
 * at a zoom level, and the zoom that fits a set of places in a box. Shared by
 * the check screen and the report (and tested here, away from the DOM).
 */
export interface LatLng {
  lat: number;
  lng: number;
}

export const TILE = 256;

/** A place's position in world pixels at `zoom` (256 * 2^zoom pixels around the world). */
export function project(p: LatLng, zoom: number): { x: number; y: number } {
  const scale = TILE * 2 ** zoom;
  const sin = Math.min(Math.max(Math.sin((p.lat * Math.PI) / 180), -0.9999), 0.9999);
  return {
    x: ((p.lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

/** The closest zoom (within min..max) at which every place fits in a box of width x height, with padding. */
export function fitZoom(points: LatLng[], width: number, height: number, pad = 48, min = 12, max = 17): number {
  if (points.length < 2) return 16;
  for (let z = max; z >= min; z--) {
    const xy = points.map((p) => project(p, z));
    const w = Math.max(...xy.map((q) => q.x)) - Math.min(...xy.map((q) => q.x));
    const h = Math.max(...xy.map((q) => q.y)) - Math.min(...xy.map((q) => q.y));
    if (w <= width - 2 * pad && h <= height - 2 * pad) return z;
  }
  return min;
}

/** Map tiles covering a box centred on `center` at `zoom`: each tile's x/y index and where it goes in the box. */
export function tilesFor(center: LatLng, zoom: number, width: number, height: number): Array<{ x: number; y: number; left: number; top: number }> {
  const c = project(center, zoom);
  const left0 = c.x - width / 2;
  const top0 = c.y - height / 2;
  const out: Array<{ x: number; y: number; left: number; top: number }> = [];
  const n = 2 ** zoom;
  for (let ty = Math.floor(top0 / TILE); ty * TILE < top0 + height; ty++) {
    for (let tx = Math.floor(left0 / TILE); tx * TILE < left0 + width; tx++) {
      if (ty < 0 || ty >= n) continue;
      out.push({ x: ((tx % n) + n) % n, y: ty, left: tx * TILE - left0, top: ty * TILE - top0 });
    }
  }
  return out;
}

/** Where a place goes in a box centred on `center` at `zoom` (pixels from the box's top left). */
export function placeIn(p: LatLng, center: LatLng, zoom: number, width: number, height: number): { left: number; top: number } {
  const a = project(p, zoom);
  const c = project(center, zoom);
  return { left: a.x - c.x + width / 2, top: a.y - c.y + height / 2 };
}
