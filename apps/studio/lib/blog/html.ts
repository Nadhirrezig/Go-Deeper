import type { BlogLocale } from "@vipgroup/shared";
import sanitizeHtml from "sanitize-html";
import { blockAttributes } from "./block-markup";
import { HINT_ATTRIBUTE, withoutEmptySections, withoutHints } from "./hints";
import { isSiteImageSrc } from "./images";
import { readTimeLabel } from "./post-meta";

/**
 * What a post's HTML may hold once saved: what the editor makes. The sites render it as it is, so
 * everything else (scripts, styles, event handlers, other links, outside images) is removed here.
 * An image stays only as one of the site's own (`/api/r2/blog/<uuid>.webp`, see images.ts); a
 * <div> keeps only a layout block's settings (block-markup.ts). A paragraph or a title keeps its
 * template hint (hints.ts): a draft is saved with its hints and the parts left empty under them,
 * and loses them only when it goes online (onlineHtml).
 */
const CLEAN: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "h2",
    "h3",
    "strong",
    "em",
    "u",
    "s",
    "a",
    "ul",
    "ol",
    "li",
    "blockquote",
    "br",
    "hr",
    "code",
    "pre",
    "img",
    "div",
    "figure",
    "figcaption",
  ],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    img: ["src", "alt"],
    div: ["data-block", "data-side"],
    p: [HINT_ATTRIBUTE],
    h2: [HINT_ATTRIBUTE],
    h3: [HINT_ATTRIBUTE],
  },
  exclusiveFilter: (frame) => frame.tag === "img" && !isSiteImageSrc(frame.attribs.src ?? ""),
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowProtocolRelative: false,
  transformTags: {
    // Pasted content: the page's own <h1> is the title, so headings start at h2.
    b: "strong",
    i: "em",
    h1: "h2",
    h4: "h3",
    h5: "h3",
    h6: "h3",
    // A link keeps its address; one opening a new tab also gets rel="noopener noreferrer".
    a: (tagName, attribs) => {
      const kept: sanitizeHtml.Attributes = {};
      if (attribs.href) kept.href = attribs.href;
      if (attribs.target === "_blank") {
        kept.target = "_blank";
        kept.rel = "noopener noreferrer";
      }
      return { tagName, attribs: kept };
    },
    div: (tagName, attribs) => ({ tagName, attribs: blockAttributes(attribs) }),
  },
};

/** Empty paragraphs at the end: the editor always keeps one (to type after a list or a title). */
const withoutEndParagraphs = (html: string) =>
  html.trim().replace(/(?:<p>\s*(?:<br\s*\/?>)?\s*<\/p>)+$/, "");

export function cleanBlogHtml(html: string): string {
  return withoutEndParagraphs(sanitizeHtml(html, CLEAN));
}

/**
 * A version's saved HTML as it goes online (Publier) and as Aperçu shows it: without its template
 * hints, the parts left empty under them, nor the titles of the sections nobody wrote in.
 */
export const onlineHtml = (html: string): string =>
  withoutEndParagraphs(withoutHints(withoutEmptySections(html)));

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A `text` post (paragraphs separated by blank lines, as n8n writes) as editor HTML. */
export function textToHtml(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** "4 min read" / "4 min de lecture" at 200 words a minute (1 at least), as vipvisa's API counts. */
/** The words of a post's HTML, without tags. */
export function plainText(html: string): string {
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} }).trim();
}

export function readTime(html: string, locale: BlogLocale): string {
  return readTimeLabel(plainText(html).split(/\s+/).filter(Boolean).length, locale);
}
