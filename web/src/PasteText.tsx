import { pasteBlocks, pasteHtml, pastePlain } from "../../src/shared/paste.js";

/** Code (structured data) is pasted as written; everything else is Markdown we show and copy as the owner would see it. */
const isCode = (text: string) => text.trim().startsWith("<");

/** The fix text as it will look on the site: headings, paragraphs and lists, no "#" or "**". */
export function PasteText({ text }: { text: string }) {
  if (isCode(text)) return <p className="paste-code">{text}</p>;
  return (
    <div className="paste-text">
      {pasteBlocks(text).map((b, i) =>
        b.kind === "h" ? <h4 key={i}>{b.text}</h4> : b.kind === "p" ? <p key={i}>{b.text}</p> : <ul key={i}>{b.items.map((it, j) => <li key={j}>{it}</li>)}</ul>,
      )}
    </div>
  );
}

/** Copy rich text (website editors keep the headings and lists) with a plain-text fallback without Markdown marks. */
export async function copyForWebsite(text: string) {
  if (isCode(text)) return navigator.clipboard.writeText(text).catch(() => undefined);
  const plain = pastePlain(text);
  try {
    await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([pasteHtml(text)], { type: "text/html" }), "text/plain": new Blob([plain], { type: "text/plain" }) })]);
  } catch {
    await navigator.clipboard.writeText(plain).catch(() => undefined);
  }
}
