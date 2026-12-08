import type { BlogSite } from "@vipgroup/shared";

/**
 * Blog images (CLAUDE.md, "Images (B5, option B)"). An image of a post lives in its site's bucket
 * as `blog/<uuid>.webp`. Two addresses name it:
 * - on the sites and in the database: `/api/r2/blog/<uuid>.webp` (each site's own /api/r2);
 * - in the studio: `/blog-media/<site>/<uuid>.webp` (app/blog-media, read from that bucket).
 * The studio's pages convert one into the other when they load and save a post.
 * No server code here: the editor uses it too.
 */

export const BLOG_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const BLOG_IMAGE_MAX_WIDTH = 1600;
/** What the team can upload (phones' HEIC photos are not readable by sharp: they are refused). */
export const BLOG_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
];

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const SITE_SRC = new RegExp(`^/api/r2/blog/(${UUID})\\.webp$`);
const SITE_SRC_IN_HTML = new RegExp(`/api/r2/blog/(${UUID})\\.webp`, "g");
const SITES = "vipvisa|vipdestinations|goexperience";
const STUDIO_SRC = new RegExp(`^/blog-media/(${SITES})/(${UUID})\\.webp$`);

/** A stored image: its site (bucket) and its id (`blog/<id>.webp`). */
export interface BlogImage {
  site: BlogSite;
  id: string;
}

/** Most uploads the editor reports at once (it reports them at every save). */
const MAX_UPLOADS = 500;

export const isUuid = (value: string) => new RegExp(`^${UUID}$`).test(value);
export const blogImageKey = (id: string) => `blog/${id}.webp`;
export const siteImageSrc = (id: string) => `/api/r2/blog/${id}.webp`;
export const studioImageSrc = (site: BlogSite, id: string) => `/blog-media/${site}/${id}.webp`;

/** True for an image address as the sites serve it (all a saved post may hold). */
export const isSiteImageSrc = (src: string) => SITE_SRC.test(src);

/** A saved post's HTML as the studio shows it: its images read from the site's bucket. */
export function toStudioImages(html: string, site: BlogSite): string {
  return html.replace(SITE_SRC_IN_HTML, (_, id: string) => studioImageSrc(site, id));
}

/** The editor's HTML as saved: its images (of this site only) under the sites' address. */
export function toSiteImages(html: string, site: BlogSite): string {
  const studio = new RegExp(`/blog-media/${site}/(${UUID})\\.webp`, "g");
  return html.replace(studio, (_, id: string) => siteImageSrc(id));
}

/** A saved cover as the studio shows it, or null. */
export function coverToStudio(src: string | null, site: BlogSite): string | null {
  const match = src ? SITE_SRC.exec(src) : null;
  return match ? studioImageSrc(site, match[1]!) : null;
}

/** The editor's cover as saved, or null when it is not an image of this site. */
export function coverToSite(src: string | null | undefined, site: BlogSite): string | null {
  const match = src ? STUDIO_SRC.exec(src) : null;
  return match && match[1] === site ? siteImageSrc(match[2]!) : null;
}

/**
 * Pasted HTML with only the images of this site already in the studio (a block or an image cut and
 * pasted elsewhere in the post); images copied from websites or other sites are removed.
 */
export function keepPastedImages(html: string, site: BlogSite | undefined): string {
  const own = site ? new RegExp(`\\ssrc="/blog-media/${site}/${UUID}\\.webp"`) : null;
  return html.replace(/<img\b[^>]*>/gi, (tag) => (own?.test(tag) ? tag : ""));
}

/** The image a studio address names, or null. */
export function studioImageOf(src: string): BlogImage | null {
  const match = STUDIO_SRC.exec(src);
  return match ? { site: match[1] as BlogSite, id: match[2]! } : null;
}

/**
 * The images the editor uploaded and has not reported yet (their studio addresses), as sent by the
 * browser: the valid ones, once each; null when it is not a list of addresses.
 */
export function readUploads(value: unknown): BlogImage[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_UPLOADS) return null;
  if (!value.every((src) => typeof src === "string")) return null;
  const images = new Map<string, BlogImage>();
  for (const src of value as string[]) {
    const image = studioImageOf(src);
    if (image) images.set(image.id, image);
  }
  return [...images.values()];
}

/** True when the editor's HTML or cover holds an image uploaded for a site. */
export const hasStudioImage = (text: string) => text.includes("/blog-media/");

/** Why a file cannot be sent, before sending it (null when it can). */
export function checkImageFile(file: { size: number; type: string }): string | null {
  if (!BLOG_IMAGE_TYPES.includes(file.type)) {
    return "Format non pris en charge : choisissez une image JPG, PNG, WebP, GIF ou AVIF.";
  }
  if (file.size > BLOG_IMAGE_MAX_BYTES) return "Image trop lourde : 10 Mo au plus.";
  return null;
}
