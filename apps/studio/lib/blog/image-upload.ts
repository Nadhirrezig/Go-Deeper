import { randomUUID } from "node:crypto";
import type { BlogSite } from "@vipgroup/shared";
import sharp from "sharp";
import { createR2Client, r2ConfigFromEnv, type R2Client } from "../r2/client";
import { isR2Error } from "../r2/errors";
import {
  BLOG_IMAGE_MAX_WIDTH,
  blogImageKey,
  checkImageFile,
  isUuid,
  studioImageSrc,
} from "./images";

type Env = Record<string, string | undefined>;
const read = (env: Env, name: string) => env[name]?.trim() || undefined;

/** The private R2 bucket each site reads (the flipbook ones share the same variables). */
export function blogImageBucket(site: BlogSite, env: Env = process.env): string {
  switch (site) {
    case "vipvisa":
      return read(env, "R2_BUCKET_VIPVISA") ?? "vipvisa";
    case "goexperience":
      return read(env, "R2_BUCKET") ?? "goexperience";
    case "vipdestinations":
      return read(env, "R2_BUCKET_VIPDESTINATIONS") ?? "vipdestinations";
  }
}

/** A client for a site's bucket, with the studio's R2 token (throws NOT_CONFIGURED). */
export function blogImageClient(site: BlogSite, env: Env = process.env): R2Client {
  return createR2Client({ ...r2ConfigFromEnv(env), bucket: blogImageBucket(site, env) });
}

/** A French message for the team. */
export class BlogImageError extends Error {}

/**
 * Any image the team picks, as the sites get it: WebP, turned upright (phone photos), at most
 * 1600 px wide (never enlarged), without its metadata (location, camera).
 */
export async function convertBlogImage(
  input: Uint8Array,
): Promise<{ body: Uint8Array<ArrayBuffer>; width: number; height: number }> {
  try {
    const { data, info } = await sharp(input, { animated: false })
      .rotate()
      .resize({ width: BLOG_IMAGE_MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    return { body: new Uint8Array(data), width: info.width, height: info.height };
  } catch {
    throw new BlogImageError("Image illisible : le fichier est peut-être abîmé.");
  }
}

export interface UploadedBlogImage {
  /** The image's address in the studio (the editor inserts it; saving turns it into the site's). */
  src: string;
  width: number;
  height: number;
}

/** Checks, converts and stores one image in the bucket of `site`. */
export async function uploadBlogImage(
  site: BlogSite,
  file: { size: number; type: string; arrayBuffer(): Promise<ArrayBuffer> },
  deps: { client?: R2Client; newId?: () => string } = {},
): Promise<UploadedBlogImage> {
  const refused = checkImageFile(file);
  if (refused) throw new BlogImageError(refused);
  const image = await convertBlogImage(new Uint8Array(await file.arrayBuffer()));
  const id = (deps.newId ?? randomUUID)();
  try {
    const client = deps.client ?? blogImageClient(site);
    await client.putObject(blogImageKey(id), image.body, "image/webp");
  } catch (error) {
    if (isR2Error(error) && error.code === "NOT_CONFIGURED") {
      throw new BlogImageError(
        "Le stockage des images n’est pas configuré : il manque les clés R2 dans le fichier .env.",
      );
    }
    if (isR2Error(error)) {
      throw new BlogImageError(`Envoi impossible : ${error.message}`);
    }
    throw error;
  }
  return { src: studioImageSrc(site, id), width: image.width, height: image.height };
}

/** One stored image of a site, for the studio's preview route, or null. */
export async function readBlogImage(
  site: BlogSite,
  id: string,
  client: R2Client = blogImageClient(site),
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!isUuid(id)) return null;
  const object = await client.getBytes(blogImageKey(id));
  return object?.body ?? null;
}

/** Deletes images (`blog/<uuid>.webp`) from a site's bucket, one after the other. */
export async function removeBlogImages(
  site: BlogSite,
  ids: string[],
  client: R2Client = blogImageClient(site),
): Promise<void> {
  for (const id of ids) {
    if (isUuid(id)) await client.deleteObject(blogImageKey(id));
  }
}
