/**
 * Blog posts of the three sites, one row each in the shared Neon table `blog_posts` (Module 1).
 * The lists below match the table's CHECK constraints (apps/studio/lib/blog/schema.ts).
 */

/** The sites whose blog the studio manages. */
export const BLOG_SITES = ["vipvisa", "vipdestinations", "goexperience"] as const;
export type BlogSite = (typeof BLOG_SITES)[number];

/** How the studio names each site. */
export const BLOG_SITE_NAMES: Record<BlogSite, string> = {
  vipvisa: "VIP Visa",
  vipdestinations: "VIP Destinations",
  goexperience: "GO Experience",
};

export const BLOG_LOCALES = ["fr", "en"] as const;
export type BlogLocale = (typeof BLOG_LOCALES)[number];

/** A site shows only `published` rows. */
export const BLOG_STATUSES = ["draft", "published"] as const;
export type BlogStatus = (typeof BLOG_STATUSES)[number];

/** Who wrote the row first: an n8n workflow or the team in the studio. */
export const BLOG_SOURCES = ["n8n", "studio"] as const;
export type BlogSource = (typeof BLOG_SOURCES)[number];

/** `text`: paragraphs separated by blank lines (n8n). `html`: the studio's editor. */
export const BLOG_CONTENT_FORMATS = ["text", "html"] as const;
export type BlogContentFormat = (typeof BLOG_CONTENT_FORMATS)[number];

const includes =
  <T extends string>(list: readonly T[]) =>
  (value: unknown): value is T =>
    typeof value === "string" && (list as readonly string[]).includes(value);

export const isBlogSite = includes(BLOG_SITES);
export const isBlogLocale = includes(BLOG_LOCALES);
export const isBlogStatus = includes(BLOG_STATUSES);
export const isBlogSource = includes(BLOG_SOURCES);
export const isBlogContentFormat = includes(BLOG_CONTENT_FORMATS);

/**
 * The unpublished changes of an online version (column `pending`, B7): saved by the studio, shown
 * nowhere until "Publier" puts them in the row. The sites never read them.
 */
export interface BlogPendingChanges {
  title: string;
  description: string;
  labels: string[];
  /** HTML. */
  content: string;
  /** YYYY-MM-DD. */
  date: string;
  readTime: string;
  coverImage: string | null;
}

/**
 * One language version of a post: one row of `blog_posts`. The FR and EN versions of the same
 * post share `groupId` (and their site).
 */
export interface BlogPost {
  id: string; // uuid
  groupId: string; // uuid
  site: BlogSite;
  locale: BlogLocale;
  status: BlogStatus;
  source: BlogSource;
  /** Unique per site and locale; the post's address on its site. */
  slug: string;
  title: string;
  /** Meta description (SEO). */
  description: string;
  labels: string[];
  content: string;
  contentFormat: BlogContentFormat;
  author: string;
  /** Date shown on the site, YYYY-MM-DD. */
  date: string;
  /** e.g. "5 min read". */
  readTime: string;
  /** Address of the cover image (/api/r2/blog/<uuid>.webp, served by the site), or null. */
  coverImage: string | null;
  createdAt: string; // ISO
  updatedAt: string; // ISO
  /** When the post went online; null for a draft that never was. Its slug is fixed once set. */
  publishedAt: string | null; // ISO
  /** Unpublished changes of an online version, or null. */
  pending: BlogPendingChanges | null;
}
