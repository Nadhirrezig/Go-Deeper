import { isBlogLocale, isBlogSite } from "@vipgroup/shared";
import type { BlogLocale, BlogSite } from "@vipgroup/shared";

/**
 * AI translation of one version of a post (B6), done by an n8n workflow the studio calls:
 * POST BLOG_TRANSLATE_URL with the header `X-Studio-Key: BLOG_TRANSLATE_KEY` and a
 * TranslateRequest; n8n answers a TranslatedFields. Images never reach the AI: each <img> is sent
 * as a marker (<img data-image="1" alt="…">) and put back from the markers that return.
 */

/** What the studio sends (contract with the n8n workflow, version 1). */
export interface TranslateRequest {
  version: 1;
  site: BlogSite;
  from: BlogLocale;
  to: BlogLocale;
  title: string;
  description: string;
  labels: string[];
  /** HTML of the post, images as <img data-image="N" alt="…"> markers. */
  content: string;
}

/** What the workflow answers (and what the editor receives, images restored). */
export interface TranslatedFields {
  title: string;
  description: string;
  labels: string[];
  content: string;
}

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

/** Checks the workflow's answer: four fields of the right types, a non-empty title. */
function readAnswer(answer: unknown): TranslatedFields {
  // n8n's "Respond to Webhook" may wrap the object in a one-item list.
  const body = Array.isArray(answer) && answer.length === 1 ? answer[0] : answer;
  if (typeof body === "object" && body !== null) {
    const { title, description, labels, content } = body as Record<string, unknown>;
    if (
      isString(title) &&
      title.trim() &&
      isString(description) &&
      isString(content) &&
      Array.isArray(labels) &&
      labels.every(isString)
    ) {
      return { title: title.trim(), description: description.trim(), labels, content };
    }
  }
  throw new BlogTranslateError(
    "La traduction a renvoyé une réponse incomplète : réessayez, ou vérifiez le workflow n8n.",
  );
}

export interface TranslateResult extends TranslatedFields {
  /** Images of the original that the translation lost (0 normally). */
  missingImages: number;
}

export type TranslateActionResult =
  { ok: true; fields: TranslateResult } | { ok: false; error: string };

/** Translates one version through n8n. Throws BlogTranslateError with a French message. */
export async function translateBlogVersion(
  input: Omit<TranslateRequest, "version" | "content"> & { content: string },
  config: TranslateConfig,
  deps: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<TranslateResult> {
  const { html, sources } = protectImages(input.content);
  const request: TranslateRequest = { version: 1, ...input, content: html };
  let response: Response;
  try {
    response = await (deps.fetch ?? fetch)(config.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Studio-Key": config.key },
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
  const answer = readAnswer(await response.json().catch(() => null));
  const restored = restoreImages(answer.content, sources);
  return {
    ...answer,
    labels: answer.labels.map((label) => label.trim()).filter(Boolean),
    content: restored.html,
    missingImages: restored.missing,
  };
}

/** Checks a translation request from the browser (shape only); null when it is not one. */
export function readTranslateInput(input: unknown): Omit<TranslateRequest, "version"> | null {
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
