import type { BlogLocale } from "@vipgroup/shared";

/**
 * What a post's cover (the hero, D3) shows besides its title: the labels, the date and the reading
 * time, as the editor and the preview write them. No imports beyond types: the editor runs this in
 * the browser.
 */

/** "4 min de lecture" / "4 min read": 200 words a minute, 1 minute at least. */
export function readTimeLabel(words: number, locale: BlogLocale): string {
  const minutes = Math.max(1, Math.ceil(words / 200));
  return locale === "fr" ? `${minutes} min de lecture` : `${minutes} min read`;
}

/**
 * The reading time of a post's HTML while it is being written, counted as the server counts it on
 * saving (the tags taken out, the words between them counted).
 */
export function estimateReadTime(html: string, locale: BlogLocale): string {
  const text = html.replace(/<[^>]*>/g, "").replace(/&nbsp;|&#160;/g, " ");
  return readTimeLabel(text.split(/\s+/).filter(Boolean).length, locale);
}

/** "3 déc. 2026" / "3 Dec 2026"; "" when the date is not a real day (YYYY-MM-DD). */
export function postDate(date: string, locale: BlogLocale): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const day = new Date(`${date}T00:00:00Z`);
  // "2026-02-31" would roll over to 3 March.
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) return "";
  return day.toLocaleDateString(locale === "fr" ? "fr-FR" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** The labels as typed ("Schengen, , Guide"), as the post saves them: trimmed, without blanks. */
export function labelList(typed: string): string[] {
  return typed
    .split(",")
    .map((label) => label.trim())
    .filter(Boolean);
}

/** "3 déc. 2026 · 4 min de lecture", without the parts that are missing. */
export function heroMeta(date: string, readTime: string, locale: BlogLocale): string {
  return [postDate(date, locale), readTime].filter(Boolean).join(" · ");
}
