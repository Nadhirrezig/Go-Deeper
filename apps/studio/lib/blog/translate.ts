import { isBlogLocale, isBlogSite } from "@vipgroup/shared";
import type { BlogLocale, BlogSite } from "@vipgroup/shared";
import { withoutHints } from "./hints";

/**
 * AI translation of one version of a post (B6), done by an n8n workflow that translates one text
 * at a time (docs/blog-translation-n8n.md). The studio sends each field (title, description,
 * labels, content) in its own call, all at once:
 *   POST BLOG_TRANSLATE_URL, header `X-Studio-Key: <BLOG_TRANSLATE_KEY>`,
 *   body { "text": "…", "from": "fr", "to": "en" }
 * and reads { "language": "english", "output": "…" }, however n8n wraps it. Images never reach the
 * AI: each <img> is sent as a marker (<img data-image="1" alt="…">) and put back from the markers
 * that return. A layout block's settings neither: its <div> goes as <div data-block="1"> (D2).
 * Nor a template's hints (D4): they are dropped, with the parts left empty.
 */

/** A version to translate, as the editor sends it. */
export interface TranslateInput {
  site: BlogSite;
  from: BlogLocale;
  to: BlogLocale;
  title: string;
  description: string;
  labels: string[];
  /** HTML of the post (the studio's image addresses). */
  content: string;
}

/** What one call sends to the workflow. */
export interface TranslateTextRequest {
  text: string;
  from: BlogLocale;
  to: BlogLocale;
}

/** The fields of a version, as the translation fills them. */
export type TranslateField = "title" | "description" | "labels" | "content";

export interface TranslateResult {
  title: string;
  description: string;
  labels: string[];
  /** HTML, the images put back. */
  content: string;
  /** Images of the original that the translation lost (0 normally). */
  missingImages: number;
  /** Layout blocks of the original that the translation lost (0 normally). */
  missingBlocks: number;
  /** Fields the AI says it wrote in another language than asked (to reread). */
  unsure: TranslateField[];
}

export type TranslateActionResult =
  { ok: true; fields: TranslateResult } | { ok: false; error: string };

/** A French message for the team. */
export class BlogTranslateError extends Error {}

/** Long posts take a while to translate: n8n answers only when the AI is done. */
export const TRANSLATE_TIMEOUT_MS = 120_000;

const IMG = /<img\b[^>]*>/gi;
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`, "i").exec(tag)?.[1];

/** The HTML with each image replaced by a numbered marker, and the image addresses in order. */
export function protectImages(html: string): { html: string; sources: string[] } {
  const sources: string[] = [];
  const protectedHtml = html.replace(IMG, (tag) => {
    const src = attr(tag, "src");
    if (!src) return "";
    sources.push(src);
    const alt = attr(tag, "alt");
    return `<img data-image="${sources.length}"${alt ? ` alt="${alt}"` : ""}>`;
  });
  return { html: protectedHtml, sources };
}

/**
 * The translated HTML with its markers turned back into the images (with the translated `alt`).
 * Unknown markers and any other image are dropped; `missing` counts the images that did not
 * come back.
 */
export function restoreImages(html: string, sources: string[]): { html: string; missing: number } {
  const seen = new Set<number>();
  const restored = html.replace(IMG, (tag) => {
    const n = Number(attr(tag, "data-image"));
    const src = Number.isInteger(n) ? sources[n - 1] : undefined;
    if (!src || seen.has(n)) return "";
    seen.add(n);
    const alt = attr(tag, "alt");
    return `<img src="${src}" alt="${alt ?? ""}">`;
  });
  return { html: restored, missing: sources.length - seen.size };
}

const BLOCK = /<div\b[^>]*\sdata-block="([^"]*)"[^>]*>/gi;

/**
 * The HTML with each layout block's opening tag replaced by a numbered marker
 * (<div data-block="1">), and those tags in order: the AI never sees, nor translates, a setting.
 */
export function protectBlocks(html: string): { html: string; tags: string[] } {
  const tags: string[] = [];
  const protectedHtml = html.replace(BLOCK, (tag) => {
    tags.push(tag);
    return `<div data-block="${tags.length}">`;
  });
  return { html: protectedHtml, tags };
}

/**
 * The translated HTML with its block markers turned back into the blocks' tags. An unknown or
 * repeated marker becomes a plain <div>; `missing` counts the blocks that did not come back.
 */
export function restoreBlocks(html: string, tags: string[]): { html: string; missing: number } {
  const seen = new Set<number>();
  const restored = html.replace(BLOCK, (_tag, marker: string) => {
    const n = Number(marker);
    const tag = Number.isInteger(n) ? tags[n - 1] : undefined;
    if (!tag || seen.has(n)) return "<div>";
    seen.add(n);
    return tag;
  });
  return { html: restored, missing: tags.length - seen.size };
}

/**
 * The header the key travels in: the Name of the workflow's Header Auth credential (its Value is
 * BLOG_TRANSLATE_KEY). Dashes, not underscores: some servers drop headers named with "_".
 */
export const TRANSLATE_HEADER = "X-Studio-Key";

export interface TranslateConfig {
  url: string;
  key: string;
}

/** The workflow's address and key from .env, or null when translation is not set up. */
export function translateConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): TranslateConfig | null {
  const url = env.BLOG_TRANSLATE_URL?.trim();
  const key = env.BLOG_TRANSLATE_KEY?.trim();
  return url && key ? { url, key } : null;
}

const isString = (value: unknown): value is string => typeof value === "string";
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** How the workflow names the language it wrote in. */
const LANGUAGES: Record<string, BlogLocale> = {
  english: "en",
  en: "en",
  anglais: "en",
  french: "fr",
  fr: "fr",
  français: "fr",
  francais: "fr",
};

const INCOMPLETE =
  "La traduction a renvoyé une réponse incomplète : réessayez, ou vérifiez le workflow n8n.";

/**
 * The workflow's answer, however n8n wraps it: { language, output }, { output: { language,
 * output } }, or a one-item list of either. `locale` is null when the language is not given.
 */
export function readTranslation(answer: unknown): { text: string; locale: BlogLocale | null } {
  let body = Array.isArray(answer) && answer.length === 1 ? answer[0] : answer;
  if (isObject(body) && isObject(body.output)) body = body.output;
  if (!isObject(body) || !isString(body.output)) throw new BlogTranslateError(INCOMPLETE);
  const language = isString(body.language) ? body.language.trim().toLowerCase() : "";
  return {
    // Some models start with "Detected language: English" before the text.
    text: body.output.replace(/^\s*detected language\s*:[^\n]*\n+/i, "").trim(),
    locale: LANGUAGES[language] ?? null,
  };
}

/** One text through the workflow. Throws BlogTranslateError with a French message. */
export async function translateText(
  request: TranslateTextRequest,
  config: TranslateConfig,
  deps: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<{ text: string; locale: BlogLocale | null }> {
  let response: Response;
  try {
    response = await (deps.fetch ?? fetch)(config.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", [TRANSLATE_HEADER]: config.key },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(deps.timeoutMs ?? TRANSLATE_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new BlogTranslateError("La traduction a pris trop de temps : réessayez.");
    }
    throw new BlogTranslateError(
      "Le service de traduction (n8n) ne répond pas : vérifiez qu’il est en marche.",
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw new BlogTranslateError("Le service de traduction refuse la clé du studio.");
  }
  if (response.status === 404) {
    throw new BlogTranslateError(
      "Le service de traduction est introuvable : le workflow n8n est-il activé ?",
    );
  }
  if (!response.ok) {
    throw new BlogTranslateError(
      `Le service de traduction a échoué (${response.status}) : réessayez.`,
    );
  }
  return readTranslation(await response.json().catch(() => null));
}

/**
 * Translates one version: its fields in parallel calls (empty ones are not sent), labels together
 * as "a, b, c", content with its images and blocks as markers. Throws BlogTranslateError.
 */
export async function translateBlogVersion(
  input: TranslateInput,
  config: TranslateConfig,
  deps: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<TranslateResult> {
  // A template's hints are no text to translate: they go, with the parts left empty.
  const { html: withoutImages, sources } = protectImages(withoutHints(input.content));
  const { html, tags } = protectBlocks(withoutImages);
  const labels = input.labels.map((label) => label.trim()).filter(Boolean);
  const texts: Record<TranslateField, string> = {
    title: input.title.trim(),
    description: input.description.trim(),
    labels: labels.join(", "),
    content: html.trim(),
  };
  const fields = Object.keys(texts) as TranslateField[];
  const answers = await Promise.all(
    fields.map((field) =>
      texts[field]
        ? translateText({ text: texts[field], from: input.from, to: input.to }, config, deps)
        : null,
    ),
  );
  const out = Object.fromEntries(fields.map((field, i) => [field, answers[i]])) as Record<
    TranslateField,
    { text: string; locale: BlogLocale | null } | null
  >;
  if (!out.title?.text) throw new BlogTranslateError(INCOMPLETE);

  const blocks = restoreBlocks(out.content?.text ?? "", tags);
  const restored = restoreImages(blocks.html, sources);
  return {
    title: out.title.text,
    description: out.description?.text ?? "",
    labels: (out.labels?.text ?? "")
      .split(",")
      .map((label) => label.trim())
      .filter(Boolean),
    content: restored.html,
    missingImages: restored.missing,
    missingBlocks: blocks.missing,
    unsure: fields.filter((field) => {
      const locale = out[field]?.locale;
      return Boolean(locale && locale !== input.to);
    }),
  };
}

/** Checks a translation request from the browser (shape only); null when it is not one. */
export function readTranslateInput(input: unknown): TranslateInput | null {
  if (typeof input !== "object" || input === null) return null;
  const v = input as Record<string, unknown>;
  if (!isBlogSite(v.site) || !isBlogLocale(v.from) || !isBlogLocale(v.to) || v.from === v.to) {
    return null;
  }
  if (![v.title, v.description, v.content].every(isString)) return null;
  if (!Array.isArray(v.labels) || !v.labels.every(isString)) return null;
  return {
    site: v.site,
    from: v.from,
    to: v.to,
    title: v.title as string,
    description: v.description as string,
    labels: v.labels as string[],
    content: v.content as string,
  };
}
