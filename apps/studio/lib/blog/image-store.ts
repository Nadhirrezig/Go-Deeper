import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { BLOG_SITES, type BlogSite } from "@vipgroup/shared";
import { getStorageRoot } from "../storage";
import { isUuid } from "./images";

/**
 * The studio's own copies of the blog photos that are not online yet, on its disk:
 * `<STORAGE_DIR>/blog-images/<site>/<uuid>.webp` (the Docker volume on the office PC). An upload
 * lands here; « Publier » copies a version's photos to its site's bucket, then deletes them here
 * (image-upload.ts), so a photo lives in one place: here until its post goes online, in R2 after.
 */
export interface LocalImageStore {
  save(site: BlogSite, id: string, body: Uint8Array): Promise<void>;
  /** The photo's bytes, or null when the studio has no copy of it. */
  read(site: BlogSite, id: string): Promise<Uint8Array<ArrayBuffer> | null>;
  /** Succeeds when the photo is already gone. */
  remove(site: BlogSite, id: string): Promise<void>;
  /** Every photo held, with the time it was saved. */
  list(): Promise<{ site: BlogSite; id: string; savedAt: Date }[]>;
}

/** The folder of the studio's blog photos. */
export const blogImagesDir = (): string => path.join(getStorageRoot(), "blog-images");

const FILE = /^([0-9a-f-]{36})\.webp$/;

export function localImageStore(dir: string = blogImagesDir()): LocalImageStore {
  const fileOf = (site: BlogSite, id: string) => {
    if (!BLOG_SITES.includes(site) || !isUuid(id)) throw new Error(`Not a blog image: ${id}`);
    return path.join(dir, site, `${id}.webp`);
  };
  return {
    async save(site, id, body) {
      const file = fileOf(site, id);
      await mkdir(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
      // Written aside, then renamed: a photo is never read half-written.
      const partial = `${file}.partial`;
      await writeFile(/*turbopackIgnore: true*/ partial, body);
      await rename(/*turbopackIgnore: true*/ partial, file);
    },

    async read(site, id) {
      if (!isUuid(id)) return null;
      try {
        return new Uint8Array(await readFile(/*turbopackIgnore: true*/ fileOf(site, id)));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },

    async remove(site, id) {
      if (isUuid(id)) await rm(/*turbopackIgnore: true*/ fileOf(site, id), { force: true });
    },

    async list() {
      const found: { site: BlogSite; id: string; savedAt: Date }[] = [];
      for (const site of BLOG_SITES) {
        let names: string[];
        try {
          names = await readdir(/*turbopackIgnore: true*/ path.join(dir, site));
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
          throw error;
        }
        for (const name of names) {
          const id = FILE.exec(name)?.[1];
          if (!id || !isUuid(id)) continue;
          const { mtime } = await stat(/*turbopackIgnore: true*/ path.join(dir, site, name));
          found.push({ site, id, savedAt: mtime });
        }
      }
      return found;
    },
  };
}
