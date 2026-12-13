/**
 * What the Surfaced snippet does on an owner's page, and what the preview does
 * to a copy of it: the same function, so the preview is exactly what goes live.
 *
 * `surfacedApply` must stay self-contained (no imports, no outside names): it is
 * sent to browsers as source text with `.toString()`.
 */

export interface SnippetFix {
  id: string;
  title: string;
  /** Plain text paragraphs ("## " lines become headings), optionally with JSON-LD script tags. */
  text: string;
}

export function surfacedApply(fixes: SnippetFix[]): void {
  var doc = document;
  var old = doc.querySelectorAll("[data-surfaced]");
  for (var i = 0; i < old.length; i++) old[i]!.parentNode!.removeChild(old[i]!);
  if (!fixes.length) return;

  var box = doc.createElement("section");
  box.setAttribute("data-surfaced", "updates");
  box.setAttribute("aria-label", "From the restaurant");
  // Its own surface, so it's readable on any page (dark bands, photos); the font is the site's.
  box.style.cssText =
    "box-sizing:border-box;position:relative;z-index:1;max-width:760px;margin:40px auto;padding:22px 26px;font-family:inherit;font-size:16px;line-height:1.6;text-align:left;color:#1d1d1f;background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:12px;box-shadow:0 1px 2px rgba(0,0,0,.04)";

  for (var f = 0; f < fixes.length; f++) {
    var fix = fixes[f]!;
    var text = fix.text.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, function (_m: string, json: string) {
      var s = doc.createElement("script");
      s.type = "application/ld+json";
      s.setAttribute("data-surfaced", fix.id);
      s.text = json.trim();
      doc.head.appendChild(s);
      return "";
    });
    var block = doc.createElement("div");
    block.setAttribute("data-surfaced-fix", fix.id);
    block.style.cssText = "margin:0";
    var parts = text.trim().split(/\n{2,}/);
    for (var p = 0; p < parts.length; p++) {
      var raw = parts[p]!.trim();
      if (!raw) continue;
      var heading = /^#{1,3} /.test(raw);
      var el = doc.createElement(heading ? "h3" : "p");
      el.style.cssText = heading ? "margin:18px 0 6px;font-size:1.1em" : "margin:0 0 10px";
      var lines = raw.replace(/^#{1,3} /, "").split("\n");
      for (var l = 0; l < lines.length; l++) {
        if (l) el.appendChild(doc.createElement("br"));
        el.appendChild(doc.createTextNode(lines[l]!.replace(/^- /, "• ")));
      }
      block.appendChild(el);
    }
    box.appendChild(block);
  }
  var footer = doc.querySelector("footer");
  if (footer && footer.parentNode) footer.parentNode.insertBefore(box, footer);
  else doc.body.appendChild(box);

}

/** The script served at /s/<site_key>.js: applies the published fixes and says where it's installed. */
export function snippetScript(fixes: SnippetFix[], seenUrl: string): string {
  return `/* Surfaced: adds your published updates to this page. https://surfaced-5byo.netlify.app */
(function(){
var apply=${surfacedApply.toString()};
var fixes=${JSON.stringify(fixes).replace(/</g, "\\u003c")};
function run(){try{apply(fixes);}catch(e){}}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run);else run();
try{fetch(${JSON.stringify(seenUrl)}+"?o="+encodeURIComponent(location.origin),{mode:"no-cors",keepalive:true});}catch(e){}
})();
`;
}

/**
 * An exact preview: the owner's page as String rendered it, with the fix applied
 * by the same function. The page's own scripts are dropped (it's already
 * rendered, and they could navigate the frame); <base> keeps its styles and images.
 */
export function previewHtml(pageHtml: string, pageUrl: string, fixes: SnippetFix[]): string {
  const base = `<base href="${pageUrl.replace(/"/g, "&quot;")}">`;
  let html = pageHtml.replace(/<script\b(?![^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script>/gi, "");
  html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}${base}`) : `${base}${html}`;
  const run = `<script>(${surfacedApply.toString()})(${JSON.stringify(fixes).replace(/</g, "\\u003c")});</script>`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${run}</body>`) : `${html}${run}`;
}
