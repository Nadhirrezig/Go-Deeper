import { isBlogLocale, isBlogSite } from "@vipgroup/shared";
import type { BlogLocale, BlogSite } from "@vipgroup/shared";
import { readUploads, type BlogImage } from "./images";

/** The author of every row the studio writes. */
export const BLOG_AUTHOR = "VIP Group";

/** One language version as the editor sends it. */
export interface BlogVersionDraft {
  /** The row's id when it exists, with the updated_at it was loaded with (concurrent edits). */
  id?: string;
  updatedAt?: string;
  locale: BlogLocale;
  title: string;
  description: string;
  labels: string[];
  /** YYYY-MM-DD, the date shown on the site. */
  date: string;
  /** Editor HTML; cleaned on save. */
  content: string;
}

/** A post as the editor saves it: new (no groupId) or existing. Published versions are not sent. */
export interface BlogPostDraft {
  groupId?: string;
  site: BlogSite;
  versions: BlogVersionDraft[];
  /**
   * The cover, as the studio shows it (/blog-media/<site>/<uuid>.webp): saved on every version
   * sent. null removes it; left out, each version keeps its own.
   */
  coverImage?: string | null;
  /**
   * The images uploaded since the last save (studio addresses): those the post does not hold are
   * noted for deletion (unused-images.ts).
   */
  uploads?: BlogImage[];
}

export type BlogField = "title" | "description" | "labels" | "date" | "content";

export interface BlogDraftErrors {
  /** About the whole post (or the save itself). */
  form?: string;
  versions?: Partial<Record<BlogLocale, Partial<Record<BlogField, string>>>>;
}

/** A saved version's row, so the editor can save it again without reloading. */
export interface SavedBlogVersion {
  locale: BlogLocale;
  id: string;
  updatedAt: string;
  /** An online version that now holds changes its site does not show yet. */
  pending: boolean;
}

export type SaveBlogResult =
  | { ok: true; groupId: string; versions: SavedBlogVersion[] }
  | { ok: false; errors: BlogDraftErrors };

export const BLOG_LIMITS = { title: 200, description: 500, labels: 10, label: 50 } as const;

/** "la version française" / "la version anglaise". */
export const versionName = (locale: BlogLocale) =>
  locale === "fr" ? "la version française" : "la version anglaise";

const isString = (value: unknown): value is string => typeof value === "string";
/** A real calendar day as YYYY-MM-DD (2026-02-30 is not). */
const isDay = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value;
};

/**
 * Checks a draft as received from the browser (so its shape too) and returns it trimmed, or the
 * French messages to show. A draft only needs a title per version; the studio makes the slug
 * from it when saving (editor.ts), the team never types one.
 */
export function checkBlogDraft(
  input: unknown,
): { ok: true; draft: BlogPostDraft } | { ok: false; errors: BlogDraftErrors } {
  const bad = { ok: false as const, errors: { form: "Article illisible : rechargez la page." } };
  if (typeof input !== "object" || input === null) return bad;
  const { groupId, site, versions, coverImage } = input as Record<string, unknown>;
  const uploads = readUploads((input as Record<string, unknown>).uploads);
  if (!isBlogSite(site) || !Array.isArray(versions) || !uploads) return bad;
  if (groupId !== undefined && !isString(groupId)) return bad;
  if (coverImage !== undefined && coverImage !== null && !isString(coverImage)) return bad;
  if (!versions.length) {
    return { ok: false, errors: { form: "Ajoutez au moins une version, française ou anglaise." } };
  }

  const errors: NonNullable<BlogDraftErrors["versions"]> = {};
  const seen = new Set<BlogLocale>();
  const clean: BlogVersionDraft[] = [];
  for (const raw of versions) {
    if (typeof raw !== "object" || raw === null) return bad;
    const v = raw as Record<string, unknown>;
    if (!isBlogLocale(v.locale) || seen.has(v.locale)) return bad;
    const fields = [v.title, v.description, v.date, v.content];
    if (!fields.every(isString) || !Array.isArray(v.labels) || !v.labels.every(isString)) {
      return bad;
    }
    if (
      (v.id !== undefined && !isString(v.id)) ||
      (v.updatedAt !== undefined && !isString(v.updatedAt))
    ) {
      return bad;
    }
    seen.add(v.locale);
    const version: BlogVersionDraft = {
      id: v.id as string | undefined,
      updatedAt: v.updatedAt as string | undefined,
      locale: v.locale,
      title: (v.title as string).trim(),
      description: (v.description as string).trim(),
      labels: (v.labels as string[]).map((label) => label.trim()).filter(Boolean),
      date: (v.date as string).trim(),
      content: v.content as string,
    };
    clean.push(version);

    const e: Partial<Record<BlogField, string>> = {};
    if (!version.title) e.title = "Le titre est obligatoire.";
    else if (version.title.length > BLOG_LIMITS.title) {
      e.title = `Le titre dépasse ${BLOG_LIMITS.title} caractères.`;
    }
    if (version.description.length > BLOG_LIMITS.description) {
      e.description = `La description dépasse ${BLOG_LIMITS.description} caractères.`;
    }
    if (version.labels.length > BLOG_LIMITS.labels) {
      e.labels = `${BLOG_LIMITS.labels} étiquettes au plus.`;
    } else if (version.labels.some((label) => label.length > BLOG_LIMITS.label)) {
      e.labels = `Une étiquette dépasse ${BLOG_LIMITS.label} caractères.`;
    }
    if (!isDay(version.date)) e.date = "Date invalide.";
    if (Object.keys(e).length) errors[version.locale] = e;
  }

  if (Object.keys(errors).length) return { ok: false, errors: { versions: errors } };
  const draft: BlogPostDraft = { groupId: groupId as string | undefined, site, versions: clean };
  if (coverImage !== undefined) draft.coverImage = coverImage as string | null;
  if (uploads.length) draft.uploads = uploads;
  return { ok: true, draft };
}
