/**
 * A starting template's hints (D4): a paragraph or a title of a new post's text may carry one, as
 * `data-hint="…"`, shown in grey while that part is empty (the editor: blocks.ts, globals.css).
 * A draft is saved with its hints (and an online version's pending changes, should a hint be pasted
 * there), so it reads the same after a reload; they never go online (Publier, Aperçu) nor to the
 * translation: `withoutHints` removes them, with the parts left empty.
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
