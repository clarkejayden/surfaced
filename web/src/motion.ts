/**
 * Motion for Surfaced, in the style of beUI (which is built on Motion): springs,
 * blur-fade reveals, number tickers, bars that grow into place, a sliding tab
 * indicator and pressable buttons. Uses Motion's vanilla API. Everything is
 * skipped when the visitor asks for reduced motion.
 */
import { animate, hover, inView, press, stagger } from "motion";

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const SPRING = { type: "spring", stiffness: 260, damping: 30 } as const;
const SOFT = { type: "spring", stiffness: 140, damping: 22 } as const;
// beUI motion tokens (beui.dev/docs/motion-patterns): ease-out for entrances,
// a quick weighted spring for presses, short restrained reveals.
const EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
const SPRING_PRESS = { type: "spring", stiffness: 500, damping: 30, mass: 0.6 } as const;

/** Split a heading into words that blur and rise in one after another. */
export function wordsIn(el: Element | null, delay = 0) {
  if (!el || reduced()) return;
  const walk = (node: Node): void => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) {
        const frag = document.createDocumentFragment();
        for (const part of (child.textContent ?? "").split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) frag.append(part);
          else {
            const s = document.createElement("span");
            s.className = "w";
            s.textContent = part;
            frag.append(s);
          }
        }
        child.replaceWith(frag);
      } else if (child.nodeType === Node.ELEMENT_NODE && (child as Element).tagName !== "BR") walk(child);
    }
  };
  walk(el);
  animate(
    el.querySelectorAll(".w"),
    { opacity: [0, 1], filter: ["blur(10px)", "blur(0px)"], transform: ["translateY(0.35em)", "translateY(0)"] },
    { duration: 0.5, ease: EASE, delay: stagger(0.045, { startDelay: delay }) },
  );
}

/** Fade, un-blur and lift elements as they scroll into view, staggered within a group. */
export function reveal(selector: string, root: ParentNode = document) {
  const els = [...root.querySelectorAll<HTMLElement>(selector)];
  if (reduced()) return;
  for (const el of els) {
    el.style.opacity = "0";
    inView(
      el,
      () => {
        const kids = el.dataset.stagger ? el.querySelectorAll<HTMLElement>(el.dataset.stagger) : null;
        animate(el, { opacity: [0, 1], filter: ["blur(4px)", "blur(0px)"], transform: ["translateY(8px)", "translateY(0)"] }, { duration: 0.32, ease: EASE });
        if (kids?.length)
          animate(kids, { opacity: [0, 1], transform: ["translateY(8px)", "translateY(0)"] }, { duration: 0.3, ease: EASE, delay: stagger(0.04, { startDelay: 0.06 }) });
      },
      { amount: 0.2 },
    );
  }
}

/** Roll a number up from zero when it comes into view. Keeps any prefix/suffix (%, #, "of 8"). */
export function ticker(selector: string, root: ParentNode = document) {
  for (const el of root.querySelectorAll<HTMLElement>(selector)) {
    const text = el.textContent ?? "";
    const m = /(-?\d+(?:\.\d+)?)/.exec(text);
    if (!m || reduced()) continue;
    const target = Number(m[1]);
    const decimals = m[1]!.includes(".") ? m[1]!.split(".")[1]!.length : 0;
    const [pre, post] = [text.slice(0, m.index), text.slice(m.index + m[1]!.length)];
    el.textContent = `${pre}${(0).toFixed(decimals)}${post}`;
    inView(
      el,
      () => {
        animate(0, target, {
          duration: 1.1,
          ease: EASE,
          onUpdate: (v) => (el.textContent = `${pre}${v.toFixed(decimals)}${post}`),
        });
      },
      { amount: 0.6 },
    );
  }
}

/** Bars grow from zero to their width with a spring when they come into view. */
export function growBars(selector: string, root: ParentNode = document) {
  const groups = new Map<Element, HTMLElement[]>();
  for (const bar of root.querySelectorAll<HTMLElement>(selector)) {
    const g = bar.closest("[data-bars]") ?? bar.parentElement!;
    groups.set(g, [...(groups.get(g) ?? []), bar]);
  }
  for (const [group, bars] of groups) {
    if (reduced()) continue;
    for (const b of bars) {
      b.style.transformOrigin = "left center";
      b.style.transform = "scaleX(0)";
    }
    inView(group, () => {
      animate(bars, { transform: ["scaleX(0)", "scaleX(1)"] }, { ...SOFT, delay: stagger(0.06) });
    }, { amount: 0.3 });
  }
}

/** A pill that slides between tabs like a shared layout element. */
export function slidingTabs(nav: HTMLElement | null) {
  if (!nav) return;
  const pill = document.createElement("span");
  pill.className = "tab-pill";
  nav.prepend(pill);
  const move = (a: HTMLElement | null, instant = false) => {
    if (!a) return;
    const r = a.getBoundingClientRect();
    const p = nav.getBoundingClientRect();
    const to = { x: r.left - p.left, width: r.width };
    if (instant || reduced()) {
      pill.style.transform = `translateX(${to.x}px)`;
      pill.style.width = `${to.width}px`;
    } else animate(pill, { transform: `translateX(${to.x}px)`, width: `${to.width}px` }, SPRING);
  };
  move(nav.querySelector<HTMLElement>("a.on"), true);
  new MutationObserver(() => move(nav.querySelector<HTMLElement>("a.on"))).observe(nav, { subtree: true, attributes: true, attributeFilter: ["class"] });
  addEventListener("resize", () => move(nav.querySelector<HTMLElement>("a.on"), true));
}

/** Buttons and cards give a little under the pointer, and spring back. */
export function tactile(selector: string, root: ParentNode = document) {
  if (reduced()) return;
  const els = root.querySelectorAll<HTMLElement>(selector);
  press(els, (el) => {
    animate(el, { scale: 0.97 }, SPRING_PRESS);
    return () => animate(el, { scale: 1 }, SPRING_PRESS);
  });
}

/** Cards lift toward the pointer: a slight tilt following the cursor, and a spotlight. */
export function lift(selector: string, root: ParentNode = document) {
  if (reduced()) return;
  for (const el of root.querySelectorAll<HTMLElement>(selector)) {
    hover(el, () => {
      animate(el, { y: -4 }, SPRING);
      const onMove = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        el.style.setProperty("--mx", `${(x + 0.5) * 100}%`);
        el.style.setProperty("--my", `${(y + 0.5) * 100}%`);
        animate(el, { rotateX: -y * 3, rotateY: x * 4 }, { type: "spring", stiffness: 300, damping: 25 });
      };
      el.addEventListener("pointermove", onMove);
      return () => {
        el.removeEventListener("pointermove", onMove);
        animate(el, { y: 0, rotateX: 0, rotateY: 0 }, SPRING);
      };
    });
  }
}

/** The start page's chat card: the question, then the answer, typed in on a loop. */
export function chatLoop(card: HTMLElement | null) {
  if (!card || reduced()) return;
  const q = card.querySelector<HTMLElement>(".bubble.q");
  const a = card.querySelector<HTMLElement>(".bubble.a");
  if (!q || !a) return;
  const full = a.innerHTML;
  const run = async () => {
    a.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
    await animate(q, { opacity: [0, 1], transform: ["translateY(8px) scale(.96)", "translateY(0) scale(1)"] }, SPRING);
    await animate(a, { opacity: [0, 1] }, { duration: 0.2, delay: 0.3 });
    await new Promise((r) => setTimeout(r, 1300));
    a.innerHTML = full;
    await animate(a, { filter: ["blur(4px)", "blur(0px)"], opacity: [0.4, 1] }, { duration: 0.45 });
    await new Promise((r) => setTimeout(r, 4200));
    await animate([q, a], { opacity: 0 }, { duration: 0.3 });
    run();
  };
  inView(card, () => void run(), { amount: 0.5 });
}

/** Smoothly spring a progress bar to a percentage. */
export function progressTo(bar: HTMLElement, pct: number) {
  const w = `${Math.max(3, Math.min(100, pct))}%`;
  if (reduced()) bar.style.width = w;
  else animate(bar, { width: w }, SOFT);
}

/** Count from the shown value to a new one (Test a change). */
export function countTo(el: HTMLElement, from: number, to: number) {
  if (reduced()) {
    el.textContent = String(to);
    return;
  }
  animate(from, to, { duration: 0.5, ease: EASE, onUpdate: (v) => (el.textContent = String(Math.round(v))) });
  animate(el, { scale: [1, 1.06, 1] }, { duration: 0.4 });
}

/** The detail sheet rises on a spring and the backdrop fades in. */
export function sheetIn(sheet: HTMLElement) {
  if (reduced()) return;
  animate(sheet, { opacity: [0, 1] }, { duration: 0.2 });
  const card = sheet.querySelector(".sheet-card");
  if (card) animate(card, { opacity: [0, 1], transform: ["translateY(24px) scale(.97)", "translateY(0) scale(1)"] }, SPRING);
}

/** beUI's magnetic button: leans toward the cursor (strength 0.25) and springs back on leave. */
export function magnetic(selector: string, strength = 0.25, root: ParentNode = document) {
  if (reduced() || !matchMedia("(hover: hover)").matches) return;
  for (const el of root.querySelectorAll<HTMLElement>(selector)) {
    el.addEventListener("pointermove", (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - (r.left + r.width / 2)) * strength;
      const y = (e.clientY - (r.top + r.height / 2)) * strength;
      animate(el, { x, y }, { type: "spring", stiffness: 350, damping: 20, mass: 0.5 });
    });
    el.addEventListener("pointerleave", () => animate(el, { x: 0, y: 0 }, { type: "spring", stiffness: 350, damping: 15, mass: 0.5 }));
  }
}

/** Chips drift gently around the hero card, each on its own slow loop, and pop in first. */
export function floatChips(selector: string) {
  const chips = [...document.querySelectorAll<HTMLElement>(selector)];
  if (reduced()) return;
  animate(chips, { opacity: [0, 1], scale: [0.85, 1] }, { type: "spring", stiffness: 260, damping: 20, delay: stagger(0.08, { startDelay: 0.5 }) });
  chips.forEach((c, i) => {
    const dy = 6 + (i % 3) * 3;
    animate(c, { y: [0, -dy, 0] }, { duration: 5 + i * 0.7, repeat: Infinity, ease: "easeInOut", delay: i * 0.3 });
  });
}
