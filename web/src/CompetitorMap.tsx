/**
 * The business and its nearby rivals on a real map: OpenStreetMap tiles,
 * greyed, with the business's pin and rival pins dropping in one
 * after another. Coordinates come from src/pipeline/geo.ts; the maths from
 * src/shared/mapmath.ts. No map library: tiles are plain images.
 */
import { useEffect, useRef, useState } from "react";
import type { CompetitorMap as MapData, MapPlace } from "../../src/pipeline/geo.js";
import { fitZoom, placeIn, tilesFor, type LatLng } from "../../src/shared/mapmath.js";

// OpenStreetMap's own tiles (light use, credited), greyed in CSS for a quiet base under the pins.
const TILE_URL = (x: number, y: number, z: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;

const FIT_NEAREST = 7;
const dist = (a: LatLng, b: LatLng) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * 0.76);

/**
 * Which rivals get a name label: the chosen ones, skipping any whose label
 * would sit on top of one already placed (yours always counts as placed).
 */
function labelled(map: MapData, named: Set<string>, at: (p: LatLng) => { left: number; top: number }) {
  const taken: Array<{ left: number; top: number }> = map.you ? [at(map.you)] : [];
  const clear = (p: { left: number; top: number }) => taken.every((q) => Math.abs(q.top - p.top) > 22 || p.left - q.left > 150 || q.left - p.left > 150);
  return map.rivals.map((r) => {
    const p = at(r);
    const label = named.has(r.name) && clear(p);
    if (label) taken.push(p);
    return { r, label };
  });
}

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
  // Fit the map to you and your nearest rivals, not the furthest one: a single far pin would shrink everything.
  const you = map.you;
  const nearest = you ? [...map.rivals].sort((a, b) => dist(a, you) - dist(b, you)).slice(0, FIT_NEAREST) : map.rivals;
  const fit = [...(you ? [you] : []), ...nearest];
  const zoom = fitZoom(fit, width, height, 56, 14, 17);
  const center = you && nearest.length < 2 ? you : middle(fit);
  const at = (p: LatLng) => placeIn(p, center, zoom, width, height);
  // Name the places AI picked first, then the best-rated; the rest are dots.
  const score = (r: MapPlace) => (r.ai || highlight?.includes(r.name) ? 1e6 : 0) + (r.rating ?? 0) * Math.log1p(r.reviews ?? 0);
  const named = new Set([...map.rivals].sort((a, b) => score(b) - score(a)).slice(0, labels).map((r) => r.name));
  const anyAi = map.rivals.some((r) => r.ai);

  return (
    <div ref={box} className="cmap" style={{ height }} role="img" aria-label={`Map of ${map.you?.name ?? "you"} and ${map.rivals.length} nearby rivals`}>
      {tilesFor(center, zoom, width, height).map((t) => (
        <img key={`${t.x}-${t.y}`} className="cmap-tile" src={TILE_URL(t.x, t.y, zoom)} alt="" style={{ left: t.left, top: t.top }} draggable={false} />
      ))}
      {labelled(map, named, at).map(({ r, label }, i) => (
        <Pin key={r.name} p={r} pos={at(r)} label={label} delay={150 + i * 120} />
      ))}
      {map.you && <Pin p={map.you} pos={at(map.you)} you label delay={0} />}
      {anyAi && (
        <span className="cmap-key">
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

function Pin({ p, pos, you, label, delay }: { p: MapPlace; pos: { left: number; top: number }; you?: boolean; label?: boolean; delay: number }) {
  return (
    <div className={`cmap-pin ${you ? "you" : p.ai ? "ai" : ""}`} style={{ left: pos.left, top: pos.top, animationDelay: `${delay}ms` }} title={`${p.name}${p.rating ? ` · ${p.rating}★` : ""}${p.category ? ` · ${p.category}` : ""}`}>
      <i />
      {label && (
        <span>
          {p.name}
          {p.rating ? <em> {p.rating}★</em> : null}
        </span>
      )}
    </div>
  );
}
