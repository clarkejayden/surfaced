import { stripHighlights } from "../../../src/engines/string.js";
import type { AnswerRecord } from "../../../src/shared/types.js";

export function visible(text: string) {
  return stripHighlights(text)
    .replace(/\r\n?/g, "\n")
    .replace(/<!--[^]*?-->/g, "")
    .replace(/^\s*(?:\[\^?\d+\]|\[[^\]]+\]):[ \t].*$/gm, "")
    .replace(/^\s*(?:#{1,6}\s*)?(?:citations|sources|related links)\s*:?[ \t]*$(?:\n[^]*)/im, "")
    .replace(/!\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g, "")
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/\[\^?\d+(?:[\s,–-]+\d+)*\]/g, "")
    .replace(/<?(?:https?:\/\/|www\.)[^\s>]+>?/gi, "")
    .replace(/<[^>\n]*>/g, "")
    .replace(/(?:\*\*|__|[`])/g, "").trim();
}

export function haikuResult(row: AnswerRecord | undefined, hadSource: boolean) {
  if (!row || row.error === "Anthropic stopped before attempt")
    return {status:"missing", reason:"unattempted", text:""} as const;
  if (row.status==="error") return {status:"error", reason:row.error?.startsWith("Invalid simulator") ?
    "invalid_output" : "generation_error", text:""} as const;
  const text = visible(row.raw_text);
  if (!hadSource) return {status:"no_answer", reason:"no_frozen_sources", text:""} as const;
  if (row.status==="no_answer") return {status:"no_answer", reason:"abstention", text:""} as const;
  if (!/[\p{L}]/u.test(text)) return {status:"no_answer", reason:"no_visible_prose", text:""} as const;
  return {status:"ok", reason:"visible_prose", text} as const;
}
