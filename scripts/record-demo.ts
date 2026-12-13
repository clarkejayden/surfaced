/**
 * Records the product demo: drives the live site in Chrome and saves one clip
 * per scene (1440x900 at 2x, MP4), ready to polish in Openvid (zooms, mockup,
 * background). Frames come from Chrome's own screencast and are encoded by the
 * system ffmpeg (no Playwright video download). A visible cursor and a click
 * ripple are drawn into the page, since screencasts have no cursor.
 *
 *   node --import tsx scripts/record-demo.ts [outDir] [scene...]
 *   scenes: hook scan report plan agent (default: all)
 *
 * Every live check spends String credits; Pastis is mostly cached.
 */
import { mkdir, rename, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { chromium, type Page } from "playwright-core";

const SITE = process.env.DEMO_SITE ?? "https://surfaced-5byo.netlify.app";
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const W = 1440;
const H = 900;
const out = resolve(process.argv[2] ?? "demo-videos");
const only = process.argv.slice(3);

/** A visible cursor that follows the mouse and ripples on click. */
const CURSOR = `
(() => {
  const add = () => {
    if (document.getElementById("demo-cursor")) return;
    // Netlify's floating "Powered by Netlify" badge isn't part of the product.
    const hide = document.createElement("style");
    hide.textContent = "#nl-badge-frame{display:none!important}";
    document.head.appendChild(hide);
    const c = document.createElement("div");
    c.id = "demo-cursor";
    c.style.cssText = "position:fixed;z-index:2147483647;width:22px;height:22px;margin:-3px 0 0 -3px;pointer-events:none;transition:transform .08s;left:-50px;top:-50px";
    c.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M3 2l7 19 2.5-7.5L20 11z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.body.appendChild(c);
    addEventListener("mousemove", (e) => { c.style.left = e.clientX + "px"; c.style.top = e.clientY + "px"; }, true);
    addEventListener("mousedown", (e) => {
      const r = document.createElement("div");
      r.style.cssText = "position:fixed;z-index:2147483646;pointer-events:none;width:12px;height:12px;border-radius:50%;border:2px solid #6d5cff;left:" + (e.clientX - 6) + "px;top:" + (e.clientY - 6) + "px;transition:all .45s ease-out;opacity:.9";
      document.body.appendChild(r);
      requestAnimationFrame(() => { r.style.transform = "scale(4)"; r.style.opacity = "0"; });
      setTimeout(() => r.remove(), 500);
    }, true);
  };
  if (document.body) add(); else addEventListener("DOMContentLoaded", add);
})();`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Move the mouse to an element with a natural glide, then click it. */
async function clickOn(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`not on screen: ${selector}`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 });
  await sleep(250);
  await page.mouse.down();
  await page.mouse.up();
}

/** Scroll smoothly so an element sits near the top of the screen (code as text: tsx's helpers don't exist in the page). */
async function scrollTo(page: Page, selector: string, ms = 1400) {
  await page.evaluate(`new Promise((done) => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return done();
    const from = scrollY;
    const to = Math.max(0, el.getBoundingClientRect().top + scrollY - innerHeight * 0.18);
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ${ms});
      window.scrollTo(0, from + (to - from) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  })`);
}

/** Start a check from the start page by typing like a person. */
async function startCheck(page: Page, name: string) {
  await page.goto(`${SITE}/?demo=${Date.now()}`);
  await sleep(1000);
  mark();
  await sleep(500);
  await page.mouse.move(W * 0.5, H * 0.75, { steps: 1 });
  await clickOn(page, "#biz");
  // The click shows; focusing makes sure the typing lands (the hero's entrance animation can swallow the click).
  await page.focus("#biz");
  await page.keyboard.type(name, { delay: 110 });
  await sleep(500);
  await clickOn(page, ".s-form button[type=submit]");
}

/** Where each clip starts, in seconds since recording began: the first page load by default, or a scene's mark(). */
let markAt: number | null = null;
let recordingSince = 0;
const mark = () => {
  markAt = (performance.now() - recordingSince) / 1000;
};

const scenes: Record<string, (page: Page) => Promise<void>> = {
  /** 1. The hook: the start page, then a business typed in. */
  async hook(page) {
    await page.goto(SITE);
    await sleep(1000);
    mark();
    await sleep(1500);
    await page.mouse.move(W * 0.3, H * 0.4, { steps: 1 });
    await page.mouse.move(W * 0.45, H * 0.55, { steps: 30 });
    await sleep(800);
    await clickOn(page, "#biz");
    await page.focus("#biz");
    await page.keyboard.type("Pastis", { delay: 120 });
    await sleep(1200);
    console.log(`[typed: "${await page.inputValue("#biz")}"]`);
  },

  /** 2. The scan, start to finish: questions, map, website, answers. */
  async scan(page) {
    await startCheck(page, "Pastis");
    await page.mouse.move(W - 60, H - 60, { steps: 20 });
    await page.waitForSelector(".rh", { timeout: 180_000 });
    await sleep(1500);
  },

  /** 3. The report: score, who AI picks and the map, then the answers. */
  async report(page) {
    await startCheck(page, "Pastis");
    await page.waitForSelector(".rh", { timeout: 180_000 });
    await page.evaluate("window.scrollTo(0, 0)");
    // The clip starts at the report (the check itself is the scan scene).
    await sleep(600);
    mark();
    await sleep(3500);
    await page.mouse.move(W * 0.62, H * 0.62, { steps: 30 });
    await sleep(2500);
    await scrollTo(page, "#answers", 1800);
    await sleep(3500);
  },

  /** 4. Fix and watch: the plan, the automatic change check, weekly watching. */
  async plan(page) {
    await page.goto(`${SITE}/?report=pastis`);
    await page.waitForSelector(".rh", { timeout: 30_000 });
    await sleep(600);
    mark();
    await sleep(1500);
    await scrollTo(page, "#plan", 1600);
    await sleep(3500);
    await scrollTo(page, "#recheck", 1600);
    await sleep(4000);
    await scrollTo(page, "#monitor", 1400);
    await sleep(2500);
  },

  /** 5. The agent: a name with several locations, and the question it asks. */
  async agent(page) {
    await startCheck(page, "Joe's Pizza");
    await page.waitForSelector(".ck-ask", { timeout: 90_000 });
    await sleep(2500);
    const option = page.locator(".ck-ask").getByText(/Carmine/).first();
    const box = await option.boundingBox();
    if (box) {
      await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 25 });
      await sleep(300);
      await page.mouse.down();
      await page.mouse.up();
    }
    await sleep(900);
    await clickOn(page, ".ck-ask button:has-text('Continue')");
    // Then the questions written for this Joe's.
    await page.waitForSelector(".stage-questions li", { timeout: 90_000 }).catch(() => undefined);
    await sleep(6500);
  },
};

/** Record a scene: Chrome streams every frame it paints; the latest is written 30 times a second. */
async function record(page: Page, file: string, run: (page: Page) => Promise<void>) {
  const cdp = await page.context().newCDPSession(page);
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", "30", "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-movflags", "+faststart", file]);
  ff.stdin.on("error", () => undefined);
  let last: Buffer | null = null;
  cdp.on("Page.screencastFrame", (f) => {
    last = Buffer.from(f.data, "base64");
    void cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined);
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });
  markAt = null;
  recordingSince = performance.now();
  const tick = setInterval(() => last && ff.stdin.write(last), 1000 / 30);
  try {
    await run(page);
  } finally {
    clearInterval(tick);
    await cdp.send("Page.stopScreencast").catch(() => undefined);
    ff.stdin.end();
    await new Promise((r) => ff.on("close", r));
  }
  // Cut the clip to start at the scene's mark.
  const at = markAt as number | null;
  if (at !== null && at > 0.2) {
    const tmp = file.replace(/\.mp4$/, ".full.mp4");
    await rename(file, tmp);
    await new Promise((r) => spawn("ffmpeg", ["-y", "-loglevel", "error", "-ss", at.toFixed(2), "-i", tmp, "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file]).on("close", r));
    await rm(tmp, { force: true });
  }
}

async function main() {
  await mkdir(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--force-device-scale-factor=2"] });
  for (const [name, run] of Object.entries(scenes)) {
    if (only.length && !only.includes(name)) continue;
    const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
    await context.addInitScript(CURSOR);
    const page = await context.newPage();
    const n = Object.keys(scenes).indexOf(name) + 1;
    process.stdout.write(`recording ${name}… `);
    try {
      await record(page, join(out, `${n}-${name}.mp4`), run);
      console.log("ok");
    } catch (err) {
      console.log(`failed: ${err instanceof Error ? err.message : err}`);
    }
    await context.close();
  }
  await browser.close();
}

void main();
