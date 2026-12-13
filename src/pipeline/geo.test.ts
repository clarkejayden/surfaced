import assert from "node:assert/strict";
import { test } from "node:test";
import { fitZoom, placeIn, project, tilesFor } from "../shared/mapmath.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Geocodes are cached on disk: keep this test's out of the repo's cache/.
process.env.CACHE_DIR = mkdtempSync(join(tmpdir(), "geo-test-"));
const { competitorMap } = await import("./geo.js");

const pastis = { lat: 40.73934, lng: -74.00678 };

test("map maths: a place's spot, the zoom that fits, and the tiles under the box", () => {
  // Zoom 0: the whole world is one 256px tile; (0,0) is in the middle.
  assert.deepEqual(project({ lat: 0, lng: 0 }, 0), { x: 128, y: 128 });
  // The centre sits in the middle of the box.
  assert.deepEqual(placeIn(pastis, pastis, 15, 600, 360), { left: 300, top: 180 });
  // East is right, north is up.
  const east = placeIn({ ...pastis, lng: pastis.lng + 0.002 }, pastis, 15, 600, 360);
  const north = placeIn({ ...pastis, lat: pastis.lat + 0.002 }, pastis, 15, 600, 360);
  assert.ok(east.left > 300 && north.top < 180);
  // Places ~1 km apart fit at a city-block zoom; one place gets a close-up.
  const z = fitZoom([pastis, { lat: 40.7465, lng: -74.0014 }], 600, 360);
  assert.ok(z >= 14 && z <= 15, `zoom ${z}`);
  assert.equal(fitZoom([pastis], 600, 360), 16);
  // Tiles cover the whole box.
  const tiles = tilesFor(pastis, 15, 600, 360);
  assert.ok(tiles.some((t) => t.left <= 0 && t.top <= 0));
  assert.ok(tiles.some((t) => t.left + 256 >= 600 && t.top + 256 >= 360));
});

test("the map places the business and nearby rivals; far or unplaceable ones are left off", async () => {
  const spots: Record<string, { x: number; y: number }> = {
    "52 Gansevoort St, New York, NY 10014": { x: -74.00678, y: 40.73934 },
    "52 8th Ave, New York, NY 10014": { x: -74.0037, y: 40.7387 },
    "1 Main St, Brooklyn, NY 11201": { x: -73.99, y: 40.70 },
  };
  const fakeFetch = (async (url: string) => {
    const a = new URL(url).searchParams.get("address")!;
    const c = spots[a];
    return new Response(JSON.stringify({ result: { addressMatches: c ? [{ coordinates: c }] : [] } }));
  }) as typeof fetch;
  const map = await competitorMap(
    { position: 1, name: "Pastis", address: "52 Gansevoort St, New York, NY 10014, United States", rating: 4.6 },
    [
      { position: 2, name: "Art Bar", address: "52 8th Ave, New York, NY 10014", rating: 4.4, category: "Bar" },
      { position: 3, name: "Far Away", address: "1 Main St, Brooklyn, NY 11201" },
      { position: 4, name: "Nowhere", address: "999 Unknown Rd, Nowhere" },
      { position: 5, name: "No Address" },
    ],
    12,
    fakeFetch,
  );
  assert.equal(map.you?.name, "Pastis");
  assert.equal(map.you?.lat, 40.73934);
  assert.deepEqual(map.rivals.map((r) => r.name), ["Art Bar"]);
});
