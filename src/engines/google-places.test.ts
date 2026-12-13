import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// Results are cached on disk: keep this test's out of the repo's cache/.
process.env.CACHE_DIR = mkdtempSync(join(tmpdir(), "places-test-"));
const { googleListing, readPlace } = await import("./google-places.js");

const PLACE = {
  displayName: { text: "Pastis" },
  formattedAddress: "52 Gansevoort St, New York, NY 10014, USA",
  rating: 4.6,
  userRatingCount: 3400,
  googleMapsUri: "https://maps.google.com/?cid=1",
  reviews: [
    { rating: 5, text: { text: "Nice French bistro, the tartare was excellent." }, relativePublishTimeDescription: "a month ago", authorAttribution: { displayName: "Edward M", uri: "https://www.google.com/maps/contrib/1" } },
    { rating: 4, originalText: { text: "Loud but fun." }, authorAttribution: {} },
    { rating: 3, text: { text: "" } },
  ],
  photos: Array.from({ length: 9 }, (_, i) => ({ name: `places/abc/photos/p${i}` })),
};

test("Google's answer becomes reviews with text (best kept, empty dropped) and photo references", () => {
  const { listing, photoNames } = readPlace(PLACE);
  assert.equal(listing.name, "Pastis");
  assert.equal(listing.reviews_count, 3400);
  assert.deepEqual(
    listing.reviews.map((r) => [r.author, r.rating, r.text]),
    [
      ["Edward M", 5, "Nice French bistro, the tartare was excellent."],
      ["A Google reviewer", 4, "Loud but fun."],
    ],
  );
  assert.equal(photoNames.length, 6, "at most 6 photos");
});

test("one search and one request per photo; the key never reaches the photo URLs we keep", async () => {
  process.env.GOOGLE_MAPS_API_KEY = "test-key";
  const calls: string[] = [];
  const fake = (async (url: string, init?: RequestInit) => {
    calls.push(url);
    if (url.endsWith("places:searchText")) {
      const h = init?.headers as Record<string, string>;
      assert.equal(h["X-Goog-Api-Key"], "test-key");
      assert.match(h["X-Goog-FieldMask"] ?? "", /places\.reviews/);
      assert.equal(JSON.parse(String(init?.body)).textQuery, "Pastis, 52 Gansevoort St, New York, NY 10014");
      return new Response(JSON.stringify({ places: [PLACE] }));
    }
    const n = /photos\/(p\d)\/media/.exec(url)?.[1];
    return new Response(JSON.stringify({ photoUri: `https://lh3.googleusercontent.com/${n}` }));
  }) as typeof fetch;
  const g = await googleListing("Pastis", "52 Gansevoort St, New York, NY 10014, United States", fake);
  assert.ok(g);
  assert.equal(g.reviews.length, 2);
  assert.equal(g.photos.length, 6);
  assert.ok(g.photos.every((u) => !u.includes("test-key")));
  assert.equal(calls.length, 7, "1 search + 6 photos");

  // Cached for the day: a re-check doesn't ask Google again.
  calls.length = 0;
  await googleListing("Pastis", "52 Gansevoort St, New York, NY 10014, United States", fake);
  assert.equal(calls.length, 0);
});

test("without a key, nothing is asked and the scan skips the steps", async () => {
  delete process.env.GOOGLE_MAPS_API_KEY;
  let called = false;
  const g = await googleListing("Pastis", undefined, (async () => ((called = true), new Response("{}"))) as typeof fetch);
  assert.equal(g, null);
  assert.equal(called, false);
});
