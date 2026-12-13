/**
 * The Surfaced logo reveal (web/public/media/surfaced-reveal.mp4, the 3.5s cut), once per session,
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
    : `<video src="/media/surfaced-reveal.mp4" class="reveal" autoplay muted playsinline disablepictureinpicture disableremoteplayback aria-label="Surfaced"></video><button type="button" class="intro-skip">Skip</button>`;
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
  // It's an animation, not a clip: invisible until frames are actually moving, so a
  // paused first frame or a browser play button never shows.
  video.addEventListener("playing", () => video.classList.add("on"), { once: true });
  video.addEventListener("ended", () => window.setTimeout(done, 350), { once: true });
  // Refused (power saving) or broken: show the finished wordmark instead, briefly.
  const fallback = () => {
    video.replaceWith(Object.assign(document.createElement("img"), { src: "/media/surfaced.jpg", alt: "Surfaced" }));
    window.setTimeout(done, 1000);
  };
  video.addEventListener("error", fallback, { once: true });
  video.muted = true;
  video.play().catch(fallback);
}
