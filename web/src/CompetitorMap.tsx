/**
 * The business and its nearby rivals on a real map: OpenStreetMap tiles,
 * greyed, with the business's pin and rival pins dropping in one
 * after another. Coordinates come from src/pipeline/geo.ts; the maths from
 * src/shared/mapmath.ts. No map library: tiles are plain images.
 */
import { useEffect, useRef, useState } from "react";
import type { CompetitorMap as MapData, MapPlace } from "../../src/pipeline/geo.js";
import { fitZoom, placeIn, tilesFor, type LatLng } from "../../src/shared/mapmath.js";
import { labelWidth, placeLabels, type Side } from "../../src/shared/maplabels.js";

// OpenStreetMap's own tiles (light use, credited), greyed in CSS for a quiet base under the pins.
const TILE_URL = (x: number, y: number, z: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;

const FIT_NEAREST = 7;
const dist = (a: LatLng, b: LatLng) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * 0.76);

/** The middle of a set of places (by extent, so the map is balanced). */
function middle(points: LatLng[]): LatLng {
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  return { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lng: (Math.min(...lngs) + Math.max(...lngs)) / 2 };
}

export function CompetitorMap({ map, height = 360, labels = 6, highlight }: { map: MapData; height?: number; labels?: number; highlight?: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const points: LatLng[] = [...(map.you ? [map.you] : []), ...map.rivals];
  if (!points.length) return null;
  // Fit the map to you and AI's picks when there are some (they're the point), else your nearest rivals:
  // never to everyone, as a single far pin would shrink everything.
  const you = map.you;
  const aiPicks = map.rivals.filter((r) => r.ai);
  // Where a place stands in "Who AI picks" (the highlight list is in that order); AI's picks not in it next; nearby last.
  const rank = (r: MapPlace) => {
    const i = highlight?.indexOf(r.name) ?? -1;
    return i >= 0 ? i : r.ai ? 500 : 1000;
  };
  // AI's picks fit in the list's order (the top ones must be on the map); otherwise the nearest rivals.
  const nearest =
    aiPicks.length >= 2
      ? [...aiPicks].sort((a, b) => rank(a) - rank(b)).slice(0, FIT_NEAREST)
      : you
        ? [...map.rivals].sort((a, b) => dist(a, you) - dist(b, you)).slice(0, FIT_NEAREST)
        : map.rivals;
  const fit = [...(you ? [you] : []), ...nearest];
  const zoom = fitZoom(fit, width, height, 56, 14, 17);
  const center = you && nearest.length < 2 ? you : middle(fit);
  const at = (p: LatLng) => placeIn(p, center, zoom, width, height);
  // Names: yours first, then AI's picks in the list's order (most named first), then nearby places by rating;
  // each on whichever side of its pin has room.
  const popular = (r: MapPlace) => (r.rating ?? 0) * Math.log1p(r.reviews ?? 0);
  const order = [...map.rivals].sort((a, b) => rank(a) - rank(b) || popular(b) - popular(a));
  const anyAi = aiPicks.length > 0;
  const text = (p: MapPlace) => `${p.name}${p.rating ? ` ${p.rating}★` : ""}`;
  const sides = placeLabels(
    // When there are AI picks, nearby-only pins are "soft": a name from AI's picks may cover one when it's crowded.
    [...(you ? [{ p: you, dot: 18, bold: true }] : []), ...order.map((p) => ({ p, dot: p.ai ? 14 : 12, bold: !!p.ai }))].map(({ p, dot, bold }) => ({
      id: p.name,
      ...xy(at(p)),
      w: labelWidth(text(p), bold),
      h: 20,
      dot,
      soft: anyAi && p !== you && !p.ai,
      // The place AI picks most is always named, even if its name has to sit over other pins.
      must: p !== you && rank(p) === 0,
    })),
    width,
    height,
    labels + (you ? 1 : 0),
    [
      ...(anyAi ? [{ x: 0, y: 0, w: 230, h: 40 }] : []),
      { x: width - 170, y: height - 22, w: 170, h: 22 },
    ],
  );

  return (
    <div ref={box} className="cmap" style={{ height }} role="img" aria-label={`Map of ${map.you?.name ?? "you"} and ${map.rivals.length} nearby rivals`}>
      {tilesFor(center, zoom, width, height).map((t) => (
        <img key={`${t.x}-${t.y}`} className="cmap-tile" src={TILE_URL(t.x, t.y, zoom)} alt="" style={{ left: t.left, top: t.top }} draggable={false} />
      ))}
      {map.rivals.map((r, i) => (
        <Pin key={r.name} p={r} pos={at(r)} side={sides.get(r.name)} top={rank(r) === 0} delay={150 + i * 120} />
      ))}
      {/* Your name only where it fits: forcing it on would cover a rival's pin. The key says which pin is you. */}
      {map.you && <Pin p={map.you} pos={at(map.you)} you side={sides.get(map.you.name)} delay={0} />}
      {anyAi && (
        <span className="cmap-key">
          {you && <span className="you">You</span>}
          <span className="ai">Picked by AI</span>
          <span>Nearby</span>
        </span>
      )}
      <a className="cmap-attr" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
        © OpenStreetMap contributors
      </a>
    </div>
  );
}

const xy = (q: { left: number; top: number }) => ({ x: q.left, y: q.top });

function Pin({ p, pos, you, side, top, delay }: { p: MapPlace; pos: { left: number; top: number }; you?: boolean; side?: Side; top?: boolean; delay: number }) {
  return (
    <div className={`cmap-pin ${you ? "you" : p.ai ? "ai" : ""} ${top ? "top" : ""}`} style={{ left: pos.left, top: pos.top, animationDelay: `${delay}ms` }} title={`${p.name}${p.rating ? ` · ${p.rating}★` : ""}${p.category ? ` · ${p.category}` : ""}`}>
      <i />
      {side && (
        <span className={`l-${side}`}>
          {p.name}
          {p.rating ? <em> {p.rating}★</em> : null}
        </span>
      )}
    </div>
  );
}
