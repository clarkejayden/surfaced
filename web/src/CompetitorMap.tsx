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
  const zoom = fitZoom(points, width, height);
  const center = map.you && map.rivals.length < 2 ? map.you : middle(points);
  const at = (p: LatLng) => placeIn(p, center, zoom, width, height);
  // Name the best-rated rivals (or the ones AI picked, when given); the rest are dots.
  const named = new Set(
    (highlight?.length ? map.rivals.filter((r) => highlight.includes(r.name)) : [...map.rivals].sort((a, b) => (b.rating ?? 0) * Math.log1p(b.reviews ?? 0) - (a.rating ?? 0) * Math.log1p(a.reviews ?? 0)))
      .slice(0, labels)
      .map((r) => r.name),
  );

  return (
    <div ref={box} className="cmap" style={{ height }} role="img" aria-label={`Map of ${map.you?.name ?? "you"} and ${map.rivals.length} nearby rivals`}>
      {tilesFor(center, zoom, width, height).map((t) => (
        <img key={`${t.x}-${t.y}`} className="cmap-tile" src={TILE_URL(t.x, t.y, zoom)} alt="" style={{ left: t.left, top: t.top }} draggable={false} />
      ))}
      {map.rivals.map((r, i) => (
        <Pin key={r.name} p={r} pos={at(r)} label={named.has(r.name)} delay={150 + i * 120} />
      ))}
      {map.you && <Pin p={map.you} pos={at(map.you)} you label delay={0} />}
      <a className="cmap-attr" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
        © OpenStreetMap contributors
      </a>
    </div>
  );
}

function Pin({ p, pos, you, label, delay }: { p: MapPlace; pos: { left: number; top: number }; you?: boolean; label?: boolean; delay: number }) {
  return (
    <div className={`cmap-pin ${you ? "you" : ""}`} style={{ left: pos.left, top: pos.top, animationDelay: `${delay}ms` }} title={`${p.name}${p.rating ? ` · ${p.rating}★` : ""}${p.category ? ` · ${p.category}` : ""}`}>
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
