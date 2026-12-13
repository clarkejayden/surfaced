import assert from "node:assert/strict";
import { test } from "node:test";
import {
  copySite,
  currentStep,
  ignoreChange,
  mainPages,
  needsScan,
  newLines,
  pageLines,
  readyToRecheck,
  recheckAt,
  scanJourney,
  searchPhrase,
  startFromCopy,
  type Checkers,
} from "./journey.js";

const t0 = new Date("2026-12-13T12:00:00Z");
const later = (days: number) => new Date(t0.getTime() + days * 86_400_000);
const SITE = "https://www.joespizzanyc.com/";
const HOME = `[Menu](/menu) [Our story](https://www.joespizzanyc.com/about) [Instagram](https://instagram.com/joes) [Order now](https://order.example.com)
# Joe's Pizza
The classic New York slice since 1975, right on Carmine Street.
Plain cheese, fresh mozzarella and pepperoni by the slice.
© 2026 Joe's Pizza. All rights reserved.`;
const info = { business_id: "joes_pizza", business_name: "Joe's Pizza", website: SITE };

/** A fake site: pages by URL, and what Google returns. */
const site = (pages: Record<string, string>, google: string[] = []): Checkers => ({
  fetchPage: async (u) => pages[u] ?? null,
  searchGoogle: async () => google,
});

test("a page's lines skip noise, and its main pages come from its own links", () => {
  const lines = pageLines(HOME);
  assert.ok(lines.some((l) => l.startsWith("The classic New York slice")));
  assert.ok(!lines.some((l) => l.includes("©")), "copyright line is noise");
  assert.deepEqual(mainPages(SITE, HOME), ["https://www.joespizzanyc.com/menu", "https://www.joespizzanyc.com/about"]);
});

test("new text on the site is spotted, ignoring case, punctuation and links", () => {
  const before = pageLines(HOME);
  assert.deepEqual(newLines(before, pageLines(HOME.replace("Carmine Street.", "carmine street"))), []);
  const added = newLines(before, pageLines(`${HOME}\nNow open until 4am on Fridays and Saturdays for late-night slices.`));
  assert.deepEqual(added, ["Now open until 4am on Fridays and Saturdays for late-night slices."]);
  assert.equal(searchPhrase(added), "now open until 4am on fridays and");
});

test("copy, spot the change, see Google pick it up, then the re-check is due", async () => {
  const pages = await copySite(SITE, site({ [SITE]: HOME, "https://www.joespizzanyc.com/menu": "Cheese slice $3.50 and a whole pie for the table", "https://www.joespizzanyc.com/about": "Pino Pozzuoli opened Joe's on Carmine Street in 1975" }));
  assert.equal(pages.length, 3);
  let j = startFromCopy(null, info, pages, t0);
  assert.equal(currentStep(j), "change");

  // Nothing new yet: still waiting, looked again a day later.
  j = await scanJourney(j, site({ [SITE]: HOME }), later(1));
  assert.deepEqual([currentStep(j), j.change], ["change", undefined]);
  assert.equal(needsScan(j, later(1.5)), false);
  assert.equal(needsScan(j, later(2)), true);

  // The owner adds late-night hours: spotted on the homepage; Google doesn't have it yet.
  const changed = `${HOME}\nNow open until 4am on Fridays and Saturdays for late-night slices.`;
  j = await scanJourney(j, site({ [SITE]: changed }, ["https://www.yelp.com/biz/joes"]), later(2));
  assert.equal(currentStep(j), "google");
  assert.equal(j.change?.url, SITE);
  assert.equal(j.change?.phrase, "now open until 4am on fridays and");
  assert.equal(recheckAt(j), later(9).toISOString(), "a week after the change, if Google never shows it");

  // Google finds the new words on the site: re-check now.
  j = await scanJourney(j, site({ [SITE]: changed }, ["https://joespizzanyc.com/"]), later(4));
  assert.deepEqual([currentStep(j), readyToRecheck(j, later(4))], ["recheck", true]);

  // Re-checked: done, and the next copy remembers it.
  j = { ...j, rechecked_at: later(4).toISOString() };
  assert.equal(currentStep(j), "done");
  const next = startFromCopy(j, info, pages, later(5));
  assert.deepEqual(next.previous, { lines: j.change!.lines, rechecked_at: later(4).toISOString() });
  assert.equal(currentStep(next), "change");
});

test("without Google showing the change, the re-check waits a week", async () => {
  let j = startFromCopy(null, info, [{ url: SITE, lines: pageLines(HOME) }], t0);
  j = await scanJourney(j, site({ [SITE]: `${HOME}\nGluten-free slices now on the menu every day.` }), t0);
  assert.equal(readyToRecheck(j, later(6)), false);
  assert.equal(readyToRecheck(j, later(7)), true);
});

test("'not my change' folds the text into the copy and keeps watching", async () => {
  const feed = `${HOME}\nLatest post: Friday night line out the door on Carmine Street`;
  let j = startFromCopy(null, info, [{ url: SITE, lines: pageLines(HOME) }], t0);
  j = await scanJourney(j, site({ [SITE]: feed }), later(1));
  assert.ok(j.change);
  j = ignoreChange(j);
  assert.deepEqual([currentStep(j), j.change, j.indexed], ["change", undefined, undefined]);
  j = await scanJourney({ ...j, last_scan: undefined }, site({ [SITE]: feed }), later(2));
  assert.equal(j.change, undefined, "the same text isn't spotted again");
});

test("website copy keeps fast pages when a linked page exceeds the shared deadline", async () => {
  const controller = new AbortController();
  const menu = new URL("/menu", SITE).href;
  const about = new URL("/about", SITE).href;
  const fetched: string[] = [];
  const pages = await copySite(SITE, {
    fetchPage: async (url, signal) => {
      assert.equal(signal, controller.signal);
      fetched.push(url);
      if (url === SITE) return HOME;
      if (url === menu) {
        return new Promise<string>((_, reject) => {
          signal!.addEventListener("abort", () => reject(signal!.reason), { once: true });
        });
      }
      assert.equal(url, about);
      controller.abort();
      return "Pino Pozzuoli opened Joe's on Carmine Street in 1975.";
    },
    searchGoogle: async () => [],
  }, controller.signal);
  assert.deepEqual(fetched, [SITE, menu, about]);
  assert.deepEqual(pages.map(page => page.url), [SITE, about]);
});

test("a failed monitor scan does not record a successful website read or Google check", async () => {
  const pages = await copySite(SITE, site({ [SITE]: HOME }));
  const original = startFromCopy(null, info, pages, t0);
  const failed: Checkers = {
    fetchPage: async () => { throw new Error("page timed out"); },
    searchGoogle: async () => { throw new Error("search timed out"); },
  };
  assert.equal(await scanJourney(original, failed, later(1)), original);

  const change = { at: t0.toISOString(), url: SITE, lines: ["We now serve brunch on the weekend."], phrase: "serve brunch on the weekend" };
  const pending = { ...original, change, indexed: { ok: false, at: t0.toISOString() } };
  assert.equal(await scanJourney(pending, failed, later(1)), pending);
});
