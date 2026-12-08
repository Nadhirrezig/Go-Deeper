import { randomUUID } from "node:crypto";
import type { BlogSite } from "@vipgroup/shared";
import sharp from "sharp";
import { createR2Client, r2ConfigFromEnv, type R2Client } from "../r2/client";
import { isR2Error } from "../r2/errors";
import { localImageStore, type LocalImageStore } from "./image-store";
import {
  BLOG_IMAGE_MAX_WIDTH,
  blogImageKey,
  checkImageFile,
  isUuid,
  studioImageSrc,
} from "./images";
import type { OnlineImages } from "./publish";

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

/**
 * Checks, converts and keeps one image on the studio's disk (image-store.ts): it reaches the
 * site's bucket only when a version holding it is published (`onlineImages`).
 */
export async function uploadBlogImage(
  site: BlogSite,
  file: { size: number; type: string; arrayBuffer(): Promise<ArrayBuffer> },
  deps: { store?: LocalImageStore; newId?: () => string } = {},
): Promise<UploadedBlogImage> {
  const refused = checkImageFile(file);
  if (refused) throw new BlogImageError(refused);
  const image = await convertBlogImage(new Uint8Array(await file.arrayBuffer()));
  const id = (deps.newId ?? randomUUID)();
  try {
    await (deps.store ?? localImageStore()).save(site, id, image.body);
  } catch (error) {
    console.error("[studio] blog image not kept:", error);
    throw new BlogImageError(
      "Photo non enregistrée : le disque du studio refuse l’écriture (plein ?).",
    );
  }
  return { src: studioImageSrc(site, id), width: image.width, height: image.height };
}

/** The R2 client of a site's bucket, or null when the studio has no R2 keys. */
function clientOrNull(site: BlogSite, client?: R2Client): R2Client | null {
  if (client) return client;
  try {
    return blogImageClient(site);
  } catch (error) {
    if (isR2Error(error) && error.code === "NOT_CONFIGURED") return null;
    throw error;
  }
}

/**
 * One image of a site, for the studio's preview route, or null: the studio's own copy (not online
 * yet), else the one in the site's bucket.
 */
export async function readBlogImage(
  site: BlogSite,
  id: string,
  deps: { store?: LocalImageStore; client?: R2Client } = {},
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!isUuid(id)) return null;
  const local = await (deps.store ?? localImageStore()).read(site, id);
  if (local) return local;
  const client = clientOrNull(site, deps.client);
  if (!client) return null;
  const object = await client.getBytes(blogImageKey(id));
  return object?.body ?? null;
}

/**
 * Deletes images: the studio's copies, then the site's bucket's (`blog/<uuid>.webp`), one after
 * the other. Throws when R2 refuses (or has no keys): the caller keeps them to try again.
 */
export async function removeBlogImages(
  site: BlogSite,
  ids: string[],
  deps: { store?: LocalImageStore; client?: R2Client } = {},
): Promise<void> {
  const valid = ids.filter(isUuid);
  if (!valid.length) return;
  const store = deps.store ?? localImageStore();
  for (const id of valid) await store.remove(site, id);
  const client = deps.client ?? blogImageClient(site);
  for (const id of valid) await client.deleteObject(blogImageKey(id));
}

/**
 * « Publier »'s photos (publish.ts): copies the studio's own to the site's bucket before the
 * versions go online, and deletes those copies once they are.
 */
export function onlineImages(
  deps: { store?: LocalImageStore; client?: (site: BlogSite) => R2Client } = {},
): OnlineImages {
  const store = deps.store ?? localImageStore();
  return {
    async send(site, ids) {
      let client: R2Client;
      try {
        client = deps.client ? deps.client(site) : blogImageClient(site);
      } catch (error) {
        if (isR2Error(error) && error.code === "NOT_CONFIGURED") {
          return "Les photos ne peuvent pas être mises en ligne : il manque les clés R2 dans le fichier .env.";
        }
        throw error;
      }
      try {
        for (const id of ids) {
          const key = blogImageKey(id);
          const body = await store.read(site, id);
          if (body) await client.putObject(key, body, "image/webp");
          else if (!(await client.listObjects(key)).some((object) => object.key === key)) {
            return "Une photo de l’article est introuvable, ni sur le studio ni sur le site : remplacez-la, puis publiez.";
          }
        }
      } catch (error) {
        if (isR2Error(error))
          return `Les photos n’ont pas pu être mises en ligne : ${error.message}`;
        throw error;
      }
      return null;
    },

    async sent(site, ids) {
      for (const id of ids) {
        try {
          await store.remove(site, id);
        } catch (error) {
          console.error("[studio] blog image copy left on the studio:", id, error);
        }
      }
    },
  };
}
