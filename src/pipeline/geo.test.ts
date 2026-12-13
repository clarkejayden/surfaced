import assert from "node:assert/strict";
import { test } from "node:test";
import { fitZoom, placeIn, project, tilesFor } from "../shared/mapmath.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Geocodes are cached on disk: keep this test's out of the repo's cache/.
process.env.CACHE_DIR = mkdtempSync(join(tmpdir(), "geo-test-"));
const { cityOf, competitorMap, withAiPicks } = await import("./geo.js");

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

test("the places AI names join the map, placed from AI's own place cards", async () => {
  assert.equal(cityOf("52 Gansevoort St, New York, NY 10014, United States"), ", New York, NY");
  assert.equal(cityOf("255 Water St, Brooklyn, NY 11201"), ", Brooklyn, NY");
  assert.equal(cityOf(undefined), ", New York, NY");

  const asked: string[] = [];
  const fakeFetch = (async (url: string) => {
    const a = new URL(url).searchParams.get("address")!;
    asked.push(a);
    const c: Record<string, { x: number; y: number }> = {
      "9 Gansevoort St, New York, NY": { x: -74.0072, y: 40.7395 },
      "1 Far Rd, New York, NY": { x: -73.9, y: 40.8 },
    };
    return new Response(JSON.stringify({ result: { addressMatches: c[a] ? [{ coordinates: c[a] }] : [] } }));
  }) as typeof fetch;
  const map = {
    you: { name: "Pastis", lat: 40.73934, lng: -74.00678 },
    rivals: [{ name: "Art Bar", lat: 40.7387, lng: -74.0037 }, { name: "Mino Brasserie", lat: 40.738, lng: -74.004 }],
  };
  const out = await withAiPicks(
    map,
    [
      { name: "Art Bar", address: "52 8th Ave" },
      { name: "Estelle's", address: "9 Gansevoort St" },
      { name: "Far Place", address: "1 Far Rd" },
      { name: "No Card" },
    ],
    ", New York, NY",
    fakeFetch,
  );
  // Already on the map: tagged, not looked up again. New ones placed; too far or no address: left off.
  assert.deepEqual(asked.sort(), ["1 Far Rd, New York, NY", "9 Gansevoort St, New York, NY"]);
  assert.deepEqual(
    out.rivals.map((r) => [r.name, !!r.ai]),
    [
      ["Art Bar", true],
      ["Mino Brasserie", false],
      ["Estelle's", true],
    ],
  );
});
