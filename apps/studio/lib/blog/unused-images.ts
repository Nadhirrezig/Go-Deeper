import type { BlogSite } from "@vipgroup/shared";
import type { Pool, PoolClient } from "pg";
import type { PostRow } from "./editor";
import type { LocalImageStore } from "./image-store";
import type { BlogImage } from "./images";

/**
 * Photos a post stopped using: a cover or a photo (in the text or in a block) replaced or removed,
 * or uploaded and then not kept. A save does not delete them: Ctrl+Z or a paste in the open editor
 * can still bring one back. It notes them in `blog_unused_images` (migration 4); they are deleted
 * at the post's next confirmed action (Publier, Dépublier, Annuler les modifications, Supprimer),
 * which reloads the editor, and only once no post uses them: the studio's copy (a photo not online
 * yet, image-store.ts) and the one in their site's bucket.
 */

/** Deletes images (blog/<uuid>.webp) from a site's bucket; the actions pass R2's. */
export type RemoveImages = (site: BlogSite, ids: string[]) => Promise<void>;

type Queryable = Pool | PoolClient;
type ImageRow = Pick<PostRow, "site" | "content" | "cover_image" | "pending">;

const IMAGE_SRC =
  /\/api\/r2\/blog\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.webp/g;

/** The images a row shows or will show: in its content, its cover and its pending changes. */
export function rowImageIds(row: Pick<PostRow, "content" | "cover_image" | "pending">): string[] {
  const text = [row.content, row.cover_image, row.pending?.content, row.pending?.coverImage].join(
    " ",
  );
  return [...new Set([...text.matchAll(IMAGE_SRC)].map((match) => match[1]!))];
}

/** The images of `rows`, once each, with the site (bucket) of the row holding it. */
export function rowImages(rows: Iterable<ImageRow>): BlogImage[] {
  const found = new Map<string, BlogImage>();
  for (const row of rows) {
    for (const id of rowImageIds(row)) found.set(id, { site: row.site, id });
  }
  return [...found.values()];
}

/** Of `ids`, those no row of the table refers to (but the rows `except`): safe to delete. */
export async function unusedImages(
  client: Queryable,
  ids: string[],
  except: string[] = [],
): Promise<string[]> {
  const unused: string[] = [];
  for (const id of ids) {
    const { rows } = await client.query(
      `SELECT 1 FROM blog_posts
        WHERE NOT (id = ANY($2::uuid[]))
          AND (content LIKE $1 OR cover_image LIKE $1 OR pending::text LIKE $1)
        LIMIT 1`,
      [`%/api/r2/blog/${id}.webp%`, except],
    );
    if (!rows.length) unused.push(id);
  }
  return unused;
}

async function insertNotes(client: Queryable, groupId: string, images: BlogImage[]) {
  if (!images.length) return;
  await client.query(
    `INSERT INTO blog_unused_images (group_id, site, image_id)
     SELECT $1, site, image_id FROM unnest($2::text[], $3::uuid[]) AS noted (site, image_id)
     ON CONFLICT (group_id, image_id) DO NOTHING`,
    [groupId, images.map((image) => image.site), images.map((image) => image.id)],
  );
}

/**
 * In the transaction that changed a post: notes the images it no longer uses, among `before` (its
 * rows' images when the transaction began) and the editor's `uploads`.
 */
export async function noteUnusedImages(
  client: PoolClient,
  groupId: string,
  before: BlogImage[],
  uploads: BlogImage[] = [],
): Promise<void> {
  if (!before.length && !uploads.length) return;
  const { rows } = await client.query<ImageRow>(
    "SELECT site, content, cover_image, pending FROM blog_posts WHERE group_id = $1",
    [groupId],
  );
  const used = new Set(rowImages(rows).map((image) => image.id));
  const unused = new Map<string, BlogImage>();
  for (const image of [...before, ...uploads]) {
    if (!used.has(image.id)) unused.set(image.id, image);
  }
  await insertNotes(client, groupId, [...unused.values()]);
}

/**
 * After a confirmed action on a post: notes the editor's `uploads` too, then deletes from their
 * bucket the images noted for the post that no post uses (their notes go), and drops the notes of
 * those still in use. Returns the deleted ones. Never throws: a failure is logged, and a note whose
 * image could not be deleted stays, tried again at the post's next confirmed action.
 */
export async function removeUnusedImages(
  pool: Pool,
  groupId: string,
  removeImages: RemoveImages,
  uploads: BlogImage[] = [],
): Promise<BlogImage[]> {
  const removed: BlogImage[] = [];
  try {
    await insertNotes(pool, groupId, uploads);
    const { rows } = await pool.query<{ site: BlogSite; image_id: string }>(
      "SELECT site, image_id::text FROM blog_unused_images WHERE group_id = $1",
      [groupId],
    );
    const unused = new Set(
      await unusedImages(
        pool,
        rows.map((row) => row.image_id),
      ),
    );
    for (const { site, image_id: id } of rows) {
      if (!unused.has(id)) {
        await pool.query(
          "DELETE FROM blog_unused_images WHERE group_id = $1 AND image_id = $2::uuid",
          [groupId, id],
        );
        continue;
      }
      try {
        await removeImages(site, [id]);
      } catch (error) {
        console.error("[studio] blog image left in the bucket, tried again later:", id, error);
        continue;
      }
      await pool.query("DELETE FROM blog_unused_images WHERE image_id = $1::uuid", [id]);
      removed.push({ site, id });
    }
  } catch (error) {
    console.error("[studio] blog images not cleaned up:", error);
  }
  return removed;
}

/** How long a photo the studio holds may stay unused by any post (an upload left unsaved). */
export const LOCAL_IMAGE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Deletes from the studio's disk the photos older than 7 days that no post uses: photos sent to a
 * post that was left before it was ever saved. Runs at start-up and after « Publier ». Returns the
 * deleted ones; never throws.
 */
export async function sweepLocalImages(
  pool: Queryable,
  store: LocalImageStore,
  now: Date = new Date(),
): Promise<BlogImage[]> {
  const removed: BlogImage[] = [];
  try {
    const old = (await store.list()).filter(
      (image) => now.getTime() - image.savedAt.getTime() > LOCAL_IMAGE_MAX_AGE_MS,
    );
    if (!old.length) return removed;
    const unused = new Set(
      await unusedImages(
        pool,
        old.map((image) => image.id),
      ),
    );
    for (const { site, id } of old) {
      if (!unused.has(id)) continue;
      await store.remove(site, id);
      removed.push({ site, id });
    }
  } catch (error) {
    console.error("[studio] blog photos left on the studio's disk:", error);
  }
  return removed;
}
