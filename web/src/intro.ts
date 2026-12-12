/**
 * The Surfaced logo reveal (web/public/media/surfaced.mp4), once per session,
 * over the start page. Any click or key skips it. With reduced motion on, the
 * finished wordmark (the video's last frame) shows for a moment and fades.
 */
export function intro() {
  if (sessionStorage.getItem("surfaced:intro")) return;
  sessionStorage.setItem("surfaced:intro", "1");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = document.createElement("div");
  el.className = "intro";
  el.innerHTML = still
    ? `<img src="/media/surfaced.jpg" alt="Surfaced">`
    : `<video src="/media/surfaced.mp4" poster="/media/surfaced.jpg" autoplay muted playsinline aria-label="Surfaced"></video><button type="button" class="intro-skip">Skip</button>`;
  document.body.append(el);
  const done = () => {
    if (el.classList.contains("out")) return;
    el.classList.add("out");
    el.addEventListener("transitionend", () => el.remove(), { once: true });
    window.setTimeout(() => el.remove(), 900);
    removeEventListener("keydown", done);
  };
  el.addEventListener("click", done);
  addEventListener("keydown", done);
  if (still) {
    window.setTimeout(done, 1200);
    return;
  }
  const video = el.querySelector("video")!;
  video.addEventListener("ended", () => window.setTimeout(done, 350), { once: true });
  video.addEventListener("error", done, { once: true });
  // Autoplay can be refused (power saving): don't leave the page covered.
  video.play().catch(() => window.setTimeout(done, 1200));
}
