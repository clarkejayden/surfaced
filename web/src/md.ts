/**
 * A small, safe Markdown renderer for AI answers: headings, lists, bold,
 * italics and links. Everything is escaped first; business names are then
 * highlighted (the owner's in the accent colour).
 */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function inline(s: string): string {
  return esc(s)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_m, t, u) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
}

export function renderMarkdown(md: string, highlight: { you: string[]; others: string[] } = { you: [], others: [] }): string {
  const out: string[] = [];
  let list: "ul" | "ol" | null = null;
  let table: string[][] | null = null;
  const closeTable = () => {
    if (!table) return;
    const [head, ...rows] = table;
    out.push(`<table><thead><tr>${head!.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
    table = null;
  };
  const close = () => {
    if (list) out.push(`</${list}>`);
    list = null;
    closeTable();
  };
  for (const raw of md.split("\n")) {
    const line = raw.trimEnd();
    let m: RegExpExecArray | null;
    if (/^\s*\|.*\|\s*$/.test(line)) {
      if (list) (out.push(`</${list}>`), (list = null));
      const cells = line.trim().slice(1, -1).split("|").map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue; // the |---| row
      (table ??= []).push(cells);
      continue;
    }
    closeTable();
    if (!line.trim()) {
      close();
    } else if ((m = /^#{1,6}\s+(.*)$/.exec(line))) {
      close();
      out.push(`<h4>${inline(m[1]!)}</h4>`);
    } else if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) {
      if (list !== "ul") (close(), out.push("<ul>"), (list = "ul"));
      out.push(`<li>${inline(m[1]!)}</li>`);
    } else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) {
      if (list !== "ol") (close(), out.push("<ol>"), (list = "ol"));
      out.push(`<li>${inline(m[1]!)}</li>`);
    } else {
      close();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  close();
  let html = out.join("");
  const mark = (names: string[], cls: string) => {
    for (const n of names.filter((x) => x.length > 2).sort((a, b) => b.length - a.length)) {
      const re = new RegExp(`(?<![\\w])(${esc(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?![\\w])`, "gi");
      html = html.replace(re, `<mark class="${cls}">$1</mark>`);
    }
  };
  mark(highlight.you, "you");
  mark(highlight.others, "them");
  return html;
}
