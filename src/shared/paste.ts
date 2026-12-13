/**
 * Fix text is written as Markdown (the simulator splices it into a Markdown copy
 * of the homepage), but an owner pastes it into a website editor. These turn it
 * into what they should see and paste: blocks to show, plain text with no "#"
 * or "**", and HTML so rich editors (Squarespace, Wix, WordPress) keep the
 * headings and lists.
 */
export type PasteBlock = { kind: "h"; text: string } | { kind: "p"; text: string } | { kind: "ul"; items: string[] };

const inline = (t: string) => t.replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1$2").replace(/\[(.+?)\]\((.+?)\)/g, "$1 ($2)").trim();

export function pasteBlocks(md: string): PasteBlock[] {
  const out: PasteBlock[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "p", text: inline(para.join(" ")) });
    para = [];
  };
  for (const raw of md.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    const h = line.match(/^#{1,6}\s+(.*)$/);
    const li = line.match(/^(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (!line) flush();
    else if (h) {
      flush();
      out.push({ kind: "h", text: inline(h[1] ?? "") });
    } else if (li) {
      flush();
      const last = out[out.length - 1];
      if (last?.kind === "ul") last.items.push(inline(li[1] ?? ""));
      else out.push({ kind: "ul", items: [inline(li[1] ?? "")] });
    } else para.push(line);
  }
  flush();
  return out;
}

export function pastePlain(md: string): string {
  return pasteBlocks(md)
    .map((b) => (b.kind === "ul" ? b.items.map((i) => `• ${i}`).join("\n") : b.text))
    .join("\n\n");
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function pasteHtml(md: string): string {
  return pasteBlocks(md)
    .map((b) => (b.kind === "h" ? `<h3>${esc(b.text)}</h3>` : b.kind === "p" ? `<p>${esc(b.text)}</p>` : `<ul>${b.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`))
    .join("\n");
}
