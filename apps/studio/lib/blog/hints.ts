/**
 * A starting template's hints (D4): a paragraph or a title of a new post's text may carry one, as
 * `data-hint="…"`, shown in grey while that part is empty (the editor: blocks.ts, globals.css).
 * A draft is saved with its hints (and an online version's pending changes, should a hint be pasted
 * there), so it reads the same after a reload; they never go online (Publier, Aperçu) nor to the
 * translation: `withoutHints` removes them, with the parts left empty. Online, the title of a
 * section nobody wrote in goes too (`withoutEmptySections`).
 * No module imports here: the templates, the editor, the sanitizer and the translation read this.
 */

export const HINT_ATTRIBUTE = "data-hint";

/** An opening tag, as the editor writes it (attribute values hold no "<" or ">"). */
const TAG = /<[a-z][a-z0-9]*\b[^>]*>/gi;
const HINT = /\sdata-hint="[^"]*"/gi;
/** A list item whose only part, hinted, was left empty. */
const EMPTY_HINTED_ITEM =
  /<li\b[^>]*>\s*<p\b[^>]*\sdata-hint="[^"]*"[^>]*>(?:\s|<br\b[^>]*>)*<\/p>\s*<\/li>/gi;
/** A paragraph or a title with a hint and nothing in it. */
const EMPTY_HINTED = /<(p|h2|h3)\b[^>]*\sdata-hint="[^"]*"[^>]*>(?:\s|<br\b[^>]*>)*<\/\1>/gi;
/** A list left without items (the editor never writes one: they were hinted and empty). */
const NO_ITEMS = /<(ul|ol)\b[^>]*>\s*<\/\1>/gi;

/**
 * The editor's HTML without its hints: a hinted part left empty goes (with its list item, and its
 * list when no item is left); a part written in keeps its text, not its hint. Nothing else changes.
 */
export function withoutHints(html: string): string {
  if (!html.includes(HINT_ATTRIBUTE)) return html;
  return html
    .replace(EMPTY_HINTED_ITEM, "")
    .replace(EMPTY_HINTED, "")
    .replace(NO_ITEMS, "")
    .replace(TAG, (tag) => tag.replace(HINT, ""));
}

/** Elements without a closing tag. */
const VOID = new Set(["br", "hr", "img", "wbr"]);
const ANY_TAG = /<(\/?)([a-z][a-z0-9]*)\b[^>]*>/gi;

/** Where each top-level element of the editor's HTML starts and ends (it is well formed). */
function topLevel(html: string): { start: number; end: number }[] {
  const parts: { start: number; end: number }[] = [];
  let depth = 0;
  let start = 0;
  for (const match of html.matchAll(ANY_TAG)) {
    const [tag, closing, name] = match;
    const at = match.index;
    if (closing) {
      depth = Math.max(0, depth - 1);
      if (depth === 0) parts.push({ start, end: at + tag.length });
    } else if (VOID.has(name!.toLowerCase()) || tag.endsWith("/>")) {
      if (depth === 0) parts.push({ start: at, end: at + tag.length });
    } else {
      if (depth === 0) start = at;
      depth++;
    }
  }
  return parts;
}

const TITLE = /^<h([23])\b/i;
const BLANK = /^<(p|h2|h3)\b[^>]*>(?:\s|<br\b[^>]*>)*<\/\1>$/i;

/** What a top-level element is to its section: a title (2, 3), a hint nobody wrote in, or else. */
function kindOf(part: string): number | "hinted" | "blank" | "content" {
  if (part.includes(HINT_ATTRIBUTE)) {
    const left = part
      .replace(EMPTY_HINTED_ITEM, "")
      .replace(EMPTY_HINTED, "")
      .replace(NO_ITEMS, "");
    if (!left.trim()) return "hinted";
  }
  if (BLANK.test(part)) return "blank";
  const title = TITLE.exec(part);
  // A title written in a hinted place (a question) is the team's own text: never dropped.
  return title && !part.includes(HINT_ATTRIBUTE) ? Number(title[1]) : "content";
}

/**
 * The editor's HTML without the sections nobody wrote in (D4): a section title (h2, or h3 within
 * its h2) followed, up to the next title of its level or above, only by hints left empty (and empty
 * lines) goes, with them. A section the team wrote in (a question included), or holding a photo
 * block, stays; so does a title with no hint after it (the team's own layout). `withoutHints` then
 * removes the other hints.
 */
export function withoutEmptySections(html: string): string {
  if (!html.includes(HINT_ATTRIBUTE)) return html;
  const parts = topLevel(html).map((part) => ({
    ...part,
    kind: kindOf(html.slice(part.start, part.end)),
  }));
  const dropped = new Set<number>();
  // From the end: a subsection is settled before the section holding it.
  for (let i = parts.length - 1; i >= 0; i--) {
    const level = parts[i]!.kind;
    if (typeof level !== "number") continue;
    const section: number[] = [];
    let hinted = false;
    let empty = true;
    for (let j = i + 1; j < parts.length; j++) {
      const kind = parts[j]!.kind;
      if (typeof kind === "number" && kind <= level) break;
      if (kind === "hinted" || dropped.has(j)) hinted = true;
      else if (kind !== "blank") {
        empty = false;
        break;
      }
      section.push(j);
    }
    if (empty && hinted) for (const index of [i, ...section]) dropped.add(index);
  }
  if (!dropped.size) return html;
  let kept = "";
  let from = 0;
  for (const index of [...dropped].sort((a, b) => a - b)) {
    kept += html.slice(from, parts[index]!.start);
    from = parts[index]!.end;
  }
  return kept + html.slice(from);
}
