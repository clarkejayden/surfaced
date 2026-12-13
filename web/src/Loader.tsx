/**
 * Loading screen: the Surfaced logo reveal (web/public/media/surfaced-reveal.mp4,
 * 3.5s) plays once while a report loads, then holds on its last frame, the
 * finished wordmark, with a progress line running under it until the report is
 * ready. The background matches the video's (#faf8f4 as Chrome renders it) so its edges never show.
 * With reduced motion, the finished wordmark shows still. Styles: `.ld*` in styles.css.
 */
export function Loader({ label = "Loading your report" }: { label?: string }) {
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  return (
    <div className="ld" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="ld-stage" aria-hidden="true">
        {still ? (
          <img src="/media/surfaced.jpg" alt="" />
        ) : (
          <video
            className="reveal"
            src="/media/surfaced-reveal.mp4"
            autoPlay
            muted
            playsInline
            disablePictureInPicture
            preload="auto"
            // An animation, not a clip: hidden until frames move (no paused frame or play button),
            // and if the browser refuses to play it, the finished wordmark instead.
            onPlaying={(e) => e.currentTarget.classList.add("on")}
            ref={(v) => {
              if (!v) return;
              v.muted = true;
              v.play().catch(() => v.replaceWith(Object.assign(document.createElement("img"), { src: "/media/surfaced.jpg", alt: "" })));
            }}
          />
        )}
        {/* Under the wordmark: it spans 17%–83% of the frame's width and ends 63% down. */}
        <span className="ld-track">
          <span className="ld-bar" />
        </span>
      </div>
    </div>
  );
}
