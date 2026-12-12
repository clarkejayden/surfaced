import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { normalize } from "../../../src/scoring/match.ts";
import { canonicalOrganicUrl } from "../../../src/simulator/organic.ts";

export const sha256 = input => createHash("sha256").update(input).digest("hex");
export const hashJson = value => sha256(JSON.stringify(value));
export const requestFor = (query, coordinates) => ({
  query, coordinates, searchType: "places", aiMode: false, aiOverview: false,
});

function shortText(value, limit) {
  if (typeof value !== "string" || /[\p{C}<>]|https?:\/\//u.test(value)) return;
  const text = value.trim().replace(/\s+/g, " ");
  return text && text.length <= limit ? text : undefined;
}

function mapsCid(value) {
  const url = canonicalOrganicUrl(value);
  const match = url?.match(/^https:\/\/www\.google\.com\/maps\?cid=(\d{1,20})$/);
  return match && match[1] !== "0" ? url : undefined;
}

function candidate(row) {
  const name = shortText(row?.name, 100);
  const address = shortText(row?.address, 160);
  const category = shortText(row?.category, 60);
  const url = mapsCid(row?.mapsUrl);
  if (!name || !address || !category || !url || !Number.isInteger(row.position) || row.position < 1) return;
  return { rank: row.position, name, address, category, url };
}

export function curatePlaces(prompts, coordinates, captures) {
  assert.equal(captures.length, prompts.length, "Expected one places response per prompt");
  return prompts.map(({ id, text }, i) => {
    const { request, response, captured_at } = captures[i];
    assert.deepEqual(request, requestFor(text, coordinates), `Places request mismatch for ${id}`);
    assert.ok(Number.isFinite(Date.parse(captured_at)), `Invalid capture time for ${id}`);
    const places = response.structuredContent?.places;
    assert.ok(!response.isError && Array.isArray(places), `Missing places response for ${id}`);
    const ranked = places.map(candidate).filter(Boolean).sort((a, b) => a.rank - b.rank);
    const urls = new Set();
    const venues = new Set();
    const usable = ranked.filter(({ name, address, url }) => {
      const venue = normalize(name + " " + address);
      if (urls.has(url) || venues.has(venue)) return false;
      urls.add(url);
      venues.add(venue);
      return true;
    });
    return { prompt: id, request, captured_at, returned: places.length, usable: usable.length, candidates: usable.slice(0, 5) };
  });
}

export function validatePlaces(receipt, prompts, coordinates, promptHash, rawBytes) {
  assert.equal(receipt.prompts_sha256, promptHash, "Places receipt prompt hash mismatch");
  assert.equal(receipt.tool, "string/web_access_search");
  assert.match(receipt.raw_sha256, /^[a-f0-9]{64}$/);
  assert.equal(hashJson(receipt.queries), receipt.queries_sha256, "Places receipt content hash mismatch");
  assert.deepEqual(receipt.queries.map(row => row.prompt), prompts.map(({ id }) => id), "Places receipt prompt IDs mismatch");
  for (const [i, row] of receipt.queries.entries()) {
    assert.deepEqual(row.request, requestFor(prompts[i].text, coordinates), `Places receipt request mismatch for ${row.prompt}`);
    assert.ok(Number.isFinite(Date.parse(row.captured_at)));
    assert.ok(Number.isInteger(row.usable) && Number.isInteger(row.returned) && row.usable >= 0 && row.returned >= row.usable);
    assert.equal(row.candidates.length, Math.min(5, row.usable));
    const expected = curatePlaces([prompts[i]], coordinates, [{
      request: row.request, captured_at: row.captured_at,
      response: { structuredContent: { places: row.candidates.map(({ rank, url, ...rest }) => ({ ...rest, position: rank, mapsUrl: url })) } },
    }])[0].candidates;
    assert.ok(isDeepStrictEqual(row.candidates, expected), `Invalid, duplicate or unordered places in ${row.prompt}`);
  }
  if (rawBytes) {
    assert.equal(sha256(rawBytes), receipt.raw_sha256, "Raw places hash mismatch");
    assert.deepEqual(curatePlaces(prompts, coordinates, JSON.parse(rawBytes)), receipt.queries, "Raw places disagree with receipt");
  }
}

export function augment(baseline, queries) {
  const snapshots = { ...baseline.snapshots };
  const context = {};
  const appendedSourceIds = new Set();
  for (const { prompt, captured_at, candidates } of queries) {
    const ids = baseline.context[prompt];
    const existing = new Set(ids.map(id => canonicalOrganicUrl(snapshots[id].url)));
    context[prompt] = [...ids];
    for (const { rank, name, address, category, url } of candidates) {
      if (existing.has(url)) continue;
      existing.add(url);
      const id = "places-" + hashJson([prompt, url]);
      assert.ok(!Object.hasOwn(snapshots, id), "Places snapshot ID collision");
      snapshots[id] = {
        id, url, kind: "google_business_profile", fetched_at: captured_at,
        markdown: ["Google Places listing", name, address, category].join("\n"),
        retrieval: { channel: "local_pack", rank },
      };
      context[prompt].push(id);
      appendedSourceIds.add(id);
    }
  }
  const id = baseline.id + "~places-" + hashJson(queries).slice(0, 12);
  return { set: { id, context, snapshots }, appendedSourceIds };
}
