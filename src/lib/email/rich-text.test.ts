import { describe, expect, it } from "vitest";

import type { EventDescription } from "@/lib/event-description";
import { renderRichTextHtml } from "./rich-text";

/** The markup without its inline styles. */
const plain = (value: EventDescription) => renderRichTextHtml(value).replace(/ style="[^"]*"/g, "");

describe("renderRichTextHtml", () => {
  it("renders marks, links and line breaks", () => {
    expect(
      plain([{ type: "paragraph", spans: [{ text: "Join " , bold: true }, { text: "Discord", italic: true, href: "https://discord.gg/x?a=1&b=2" }, { text: "\nSoon" }] }])
    ).toBe('<div><p><strong>Join </strong><a href="https://discord.gg/x?a=1&amp;b=2"><em>Discord</em></a><br>Soon</p></div>');
  });

  it("groups list items and keeps a numbered list's start", () => {
    expect(
      plain([
        { type: "list-item", spans: [{ text: "a" }] },
        { type: "list-item", spans: [{ text: "b" }] },
        { type: "ordered-item", start: 3, spans: [{ text: "c" }] },
        { type: "ordered-item", spans: [{ text: "d" }] },
        { type: "ordered-item", start: 1, spans: [{ text: "e" }] },
      ])
    ).toBe('<div><ul><li>a</li><li>b</li></ul><ol start="3"><li>c</li><li>d</li></ol><ol><li>e</li></ol></div>');
  });

  it("escapes text and drops a link that isn't safe", () => {
    const html = plain([{ type: "paragraph", spans: [{ text: '<img src=x onerror="a">', href: "javascript:alert(1)" }] }]);
    expect(html).toBe("<div><p>&lt;img src=x onerror=&quot;a&quot;&gt;</p></div>");
  });

  it("widens the gap for blank lines, however many, and drops them at the ends", () => {
    const blank = { type: "paragraph" as const, spans: [{ text: " " }] };
    const line = (text: string) => ({ type: "paragraph" as const, spans: [{ text }] });
    const item = (text: string) => ({ type: "list-item" as const, spans: [{ text }] });
    const blocks = [blank, line("a"), line("b"), blank, line("c"), blank, blank, item("d"), blank, line("e"), blank];

    expect(plain(blocks)).toBe("<div><p>a</p><p>b</p><p>c</p><ul><li>d</li></ul><p>e</p></div>");
    const gaps = [...renderRichTextHtml(blocks).matchAll(/<(?:p|ul) style="margin:0 0 (\d+)px/g)].map(([, px]) => Number(px));
    expect(gaps).toEqual([8, 20, 20, 20, 8]);
    expect(renderRichTextHtml([blank])).toBe("");
  });
});
