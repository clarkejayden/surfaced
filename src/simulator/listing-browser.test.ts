import assert from "node:assert/strict";
import { test } from "node:test";
import { signedInListingBrowser } from "./browser.js";

test("signed-in listing capture accepts a resolved public place and rejects partial or blocked captures", async () => {
  const url = "https://www.google.com/maps?cid=123";
  const listing = { statusCode: 200, finalUrl: "https://www.google.com/maps/place/Studio", body: "# Studio\nOpen Friday" };
  const capture = signedInListingBrowser(async (requested) => {
    assert.equal(requested, url);
    return listing;
  });
  assert.deepEqual(await capture(url, "google_business_profile"), {
    status: 200, finalUrl: listing.finalUrl, markdown: listing.body,
  });
  for (const response of [
    { ...listing, error: "timed out", failedActionIndex: 0 }, { ...listing, statusCode: 403 },
    { ...listing, finalUrl: "https://accounts.google.com/signin" }, { ...listing, body: "" },
  ]) {
    await assert.rejects(signedInListingBrowser(async () => response)(url, "google_business_profile"));
  }
});
