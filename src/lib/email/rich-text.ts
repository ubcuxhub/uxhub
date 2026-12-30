import {
  orderedListNumbers,
  safeDescriptionLink,
  type DescriptionBlock,
  type DescriptionSpan,
  type EventDescription,
} from "@/lib/event-description";

import { escapeHtml } from "./layout";

const TEXT = "font-size:15px;line-height:1.5;color:#4b5563;";

function renderSpan({ text, bold, italic, href }: DescriptionSpan) {
  let html = escapeHtml(text).replace(/\n/g, "<br>");
  if (bold) html = `<strong>${html}</strong>`;
  if (italic) html = `<em>${html}</em>`;
  // Checked again here: this is the last stop before an inbox.
  const url = href && safeDescriptionLink(href);
  return url ? `<a href="${escapeHtml(url)}" style="color:#325dc4;text-decoration:underline;">${html}</a>` : html;
}

const renderSpans = (block: DescriptionBlock) => block.spans.map(renderSpan).join("");
const isBlank = (block: DescriptionBlock) =>
  block.type === "paragraph" && !block.spans.some((span) => span.text.trim());

/**
 * The builder's rich text as email HTML: inline styles only, since many
 * clients drop stylesheets. It groups list items as `EventDescription` does
 * on the page. Lines sit close together; blank lines, however many, widen the
 * gap to the one between the email's own paragraphs. At either end they are
 * dropped.
 */
export function renderRichTextHtml(value: EventDescription): string {
  const first = value.findIndex((block) => !isBlank(block));
  if (first < 0) return "";
  const blocks = value.slice(first, value.findLastIndex((block) => !isBlank(block)) + 1);
  const numbers = orderedListNumbers(blocks);

  // The margin below what ends just before `next`. Not a spacer element: its
  // line height would add to the gap.
  const gap = (next: number) => (blocks[next] && isBlank(blocks[next]) ? 20 : 8);

  const output: string[] = [];
  for (let i = 0; i < blocks.length; ) {
    const block = blocks[i];
    if (block.type === "paragraph") {
      i++;
      if (!isBlank(block)) output.push(`<p style="margin:0 0 ${gap(i)}px;${TEXT}">${renderSpans(block)}</p>`);
      continue;
    }
    const start = numbers[i];
    const items: string[] = [];
    do {
      items.push(`<li style="margin:0 0 4px;${TEXT}">${renderSpans(blocks[i])}</li>`);
      i++;
    } while (
      i < blocks.length &&
      blocks[i].type === block.type &&
      (blocks[i] as { start?: number }).start === undefined
    );
    const tag = block.type === "ordered-item" ? "ol" : "ul";
    const from = start !== null && start !== 1 ? ` start="${start}"` : "";
    output.push(`<${tag}${from} style="margin:0 0 ${gap(i)}px;padding:0 0 0 24px;${TEXT}">${items.join("")}</${tag}>`);
  }
  return `<div style="margin:0 0 20px;">${output.join("")}</div>`;
}
