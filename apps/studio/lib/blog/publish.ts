import { isBlogLocale } from "@vipgroup/shared";
import type { BlogLocale, BlogPendingChanges, BlogSite } from "@vipgroup/shared";
import type { Pool, PoolClient } from "pg";
import { emptyPhotoSlots } from "./block-markup";
import { BLOG_AUTHOR, versionName } from "./draft";
import type { BlogDraftErrors, BlogField, BlogPostDraft } from "./draft";
import { capitalize, liveHtml, POST_COLUMNS, type PostRow } from "./editor";
import { onlineHtml, plainText } from "./html";
import {
  noteUnusedImages,
  rowImageIds,
  rowImages,
  unusedImages,
  type RemoveImages,
} from "./unused-images";

export { rowImageIds, type RemoveImages };

/**
 * Publier / Dépublier / Annuler les modifications / Supprimer (B7). Each runs in one transaction on
 * the post's rows, locked, and refuses a version changed since the editor loaded it.
 */

/** A version as the editor knows it: its row and the updated_at it was loaded with. */
export interface VersionRef {
  locale: BlogLocale;
  id: string;
  updatedAt: string;
}

export type BlogActionResult = { ok: true } | { ok: false; errors: BlogDraftErrors };

/**
 * The photos of versions going online (image-upload.ts' `onlineImages`): until then they are on the
 * studio's disk only.
 */
export interface OnlineImages {
  /** Puts `ids` in the site's bucket (the studio's copies); a French message when one cannot go. */
  send(site: BlogSite, ids: string[]): Promise<string | null>;
  /** Once the versions are online: the studio's copies of `ids` go. Never throws. */
  sent(site: BlogSite, ids: string[]): Promise<void>;
}

const fail = (errors: BlogDraftErrors): BlogActionResult => ({ ok: false, errors });
const Name = (locale: BlogLocale) => capitalize(versionName(locale));

/** What a version must hold to go online, as French messages per field (empty when ready). */
export function publishProblems(fields: {
  title: string;
  description: string;
  content: string;
}): Partial<Record<BlogField, string>> {
  const problems: Partial<Record<BlogField, string>> = {};
  if (!fields.title.trim()) problems.title = "Ajoutez un titre avant de publier.";
  if (!fields.description.trim()) {
    problems.description =
      "Ajoutez une description avant de publier : elle s’affiche sur la carte de l’article et dans Google.";
  }
  // As it would go online: a template's titles over empty sections are no text.
  if (!plainText(onlineHtml(fields.content))) {
    problems.content = "Ajoutez le texte de l’article avant de publier.";
  } else if (emptyPhotoSlots(fields.content)) {
    problems.content =
      "Une photo manque dans un bloc : ajoutez-la, ou supprimez le bloc, avant de publier.";
  }
  return problems;
}

/**
 * The problems of the versions chosen in a draft about to be saved and published, or null when
 * they can go online (checked before saving, so a refused publication saves nothing).
 */
export function draftPublishProblems(
  draft: BlogPostDraft,
  locales: BlogLocale[],
): BlogDraftErrors | null {
  const versions: NonNullable<BlogDraftErrors["versions"]> = {};
  for (const locale of locales) {
    const version = draft.versions.find((candidate) => candidate.locale === locale);
    if (!version) return { form: `${Name(locale)} n’existe pas : rechargez la page.` };
    const problems = publishProblems(version);
    if (Object.keys(problems).length) versions[locale] = problems;
  }
  return Object.keys(versions).length ? { versions } : null;
}

/** A version reference as sent by the browser, or null. */
export function readVersionRef(value: unknown): VersionRef | null {
  if (typeof value !== "object" || value === null) return null;
  const { locale, id, updatedAt } = value as Record<string, unknown>;
  if (!isBlogLocale(locale) || typeof id !== "string" || typeof updatedAt !== "string") return null;
  return { locale, id, updatedAt };
}

/** One or both languages, each once, as sent by the browser, or null. */
export function readLocales(value: unknown): BlogLocale[] | null {
  if (!Array.isArray(value) || !value.length || !value.every(isBlogLocale)) return null;
  return new Set(value).size === value.length ? value : null;
}

/** The post's rows, locked for this transaction, by language. */
async function lockPost(client: PoolClient, groupId: string): Promise<Map<BlogLocale, PostRow>> {
  const { rows } = await client.query<PostRow>(
    `SELECT ${POST_COLUMNS} FROM blog_posts WHERE group_id = $1 FOR UPDATE`,
    [groupId],
  );
  return new Map(rows.map((row) => [row.locale, row]));
}

/** Runs `work` in a transaction; it returns ok to commit, anything else rolls back. */
async function inTransaction(
  pool: Pool,
  work: (client: PoolClient) => Promise<BlogActionResult>,
): Promise<BlogActionResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query(result.ok ? "COMMIT" : "ROLLBACK");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

const GONE = { form: "Cet article n’existe plus (supprimé entre-temps ?)." };
const changedMeanwhile = (locale: BlogLocale) => ({
  form: `${Name(locale)} a été modifiée entre-temps (ailleurs ?) : rechargez la page.`,
});

/** The row of `ref`, or the reason it cannot be used. */
function rowOf(
  rows: Map<BlogLocale, PostRow>,
  ref: VersionRef,
): { row: PostRow } | { errors: BlogDraftErrors } {
  if (!rows.size) return { errors: GONE };
  const row = rows.get(ref.locale);
  if (!row || row.id !== ref.id || row.updated_at.toISOString() !== ref.updatedAt) {
    return { errors: changedMeanwhile(ref.locale) };
  }
  return { row };
}

/**
 * Puts versions online: a draft becomes published (its address is fixed from then on, its
 * template hints and the parts left empty under them are dropped); an online version takes its
 * pending changes. Every version must hold a title, a description and some text
 * (publishProblems); otherwise nothing changes. Their photos are put in the site's bucket first
 * (`images`), so a site never shows a post whose photos are missing; once the versions are online,
 * the studio's copies go.
 */
export async function publishBlogVersions(
  pool: Pool,
  groupId: string,
  refs: VersionRef[],
  images: OnlineImages,
): Promise<BlogActionResult> {
  let sent: { site: BlogSite; ids: string[] } | undefined;
  const result = await inTransaction(pool, async (client) => {
    const rows = await lockPost(client, groupId);
    const targets: PostRow[] = [];
    const versions: NonNullable<BlogDraftErrors["versions"]> = {};
    for (const ref of refs) {
      const found = rowOf(rows, ref);
      if ("errors" in found) return fail(found.errors);
      const { row } = found;
      if (row.status === "published" && !row.pending) continue; // already online as it is
      const fields = row.pending ?? { ...row, content: liveHtml(row) };
      const problems = publishProblems(fields);
      if (Object.keys(problems).length) versions[row.locale] = problems;
      targets.push(row);
    }
    if (Object.keys(versions).length) return fail({ versions });

    // What goes online: a draft's content and cover, or an online version's changes.
    const ids = [
      ...new Set(
        targets.flatMap((row) =>
          rowImageIds(
            row.pending
              ? { content: row.pending.content, cover_image: row.pending.coverImage, pending: null }
              : { ...row, pending: null },
          ),
        ),
      ),
    ];
    const site = targets[0]?.site;
    if (site && ids.length) {
      const problem = await images.send(site, ids);
      if (problem) return fail({ form: problem });
      sent = { site, ids };
    }

    const before = rowImages(rows.values());
    for (const row of targets) {
      if (row.status === "draft") {
        // A template's hints stay with the draft: the site gets its content without them.
        const content = row.content_format === "html" ? onlineHtml(row.content) : row.content;
        await client.query(
          `UPDATE blog_posts
              SET status = 'published', content = $2, published_at = now(), updated_at = now()
            WHERE id = $1`,
          [row.id, content],
        );
      } else {
        await applyPending(client, row.id, row.pending!, "published");
      }
    }
    // The photos the online version showed and its changes replaced or removed.
    await noteUnusedImages(client, groupId, before);
    return { ok: true };
  });
  if (result.ok && sent) await images.sent(sent.site, sent.ids);
  return result;
}

/**
 * Writes pending changes into the row (what the site shows), with `status`, and clears them.
 * Online, the content goes without template hints (onlineHtml).
 */
async function applyPending(
  client: PoolClient,
  id: string,
  changes: BlogPendingChanges,
  status: "published" | "draft",
): Promise<void> {
  await client.query(
    `UPDATE blog_posts
        SET title = $2, description = $3, labels = $4::jsonb, content = $5,
            content_format = 'html', date = $6, read_time = $7, cover_image = $8, author = $9,
            status = $10, pending = NULL, updated_at = now()
      WHERE id = $1`,
    [
      id,
      changes.title,
      changes.description,
      JSON.stringify(changes.labels),
      status === "published" ? onlineHtml(changes.content) : changes.content,
      changes.date,
      changes.readTime,
      changes.coverImage,
      BLOG_AUTHOR,
      status,
    ],
  );
}

/**
 * Takes a version off its site: it becomes a draft again, holding its pending changes if any. Its
 * address stays the same, should it go online again.
 */
export async function unpublishBlogVersion(
  pool: Pool,
  groupId: string,
  ref: VersionRef,
): Promise<BlogActionResult> {
  return inTransaction(pool, async (client) => {
    const found = rowOf(await lockPost(client, groupId), ref);
    if ("errors" in found) return fail(found.errors);
    const { row } = found;
    if (row.status !== "published")
      return fail({ form: `${Name(ref.locale)} n’est pas en ligne.` });
    if (row.pending) {
      await applyPending(client, row.id, row.pending, "draft");
      await noteUnusedImages(client, groupId, rowImages([row]));
    } else {
      await client.query(
        "UPDATE blog_posts SET status = 'draft', updated_at = now() WHERE id = $1",
        [row.id],
      );
    }
    return { ok: true };
  });
}

/** Drops the pending changes of an online version: the editor shows what is online again. */
export async function discardBlogChanges(
  pool: Pool,
  groupId: string,
  ref: VersionRef,
): Promise<BlogActionResult> {
  return inTransaction(pool, async (client) => {
    const found = rowOf(await lockPost(client, groupId), ref);
    if ("errors" in found) return fail(found.errors);
    await client.query("UPDATE blog_posts SET pending = NULL, updated_at = now() WHERE id = $1", [
      found.row.id,
    ]);
    // The photos only its changes held.
    await noteUnusedImages(client, groupId, rowImages([found.row]));
    return { ok: true };
  });
}

/**
 * Deletes rows and then the images only they used. The rows go first (one transaction); a failure
 * to delete an image afterwards leaves an unused file in the bucket, nothing on the sites.
 */
async function deleteRows(
  pool: Pool,
  groupId: string,
  pick: (rows: Map<BlogLocale, PostRow>) => { rows: PostRow[] } | { errors: BlogDraftErrors },
  removeImages: RemoveImages,
): Promise<BlogActionResult> {
  let site: BlogSite | undefined;
  let images: string[] = [];
  const result = await inTransaction(pool, async (client) => {
    const all = await lockPost(client, groupId);
    if (!all.size) return fail(GONE);
    const picked = pick(all);
    if ("errors" in picked) return fail(picked.errors);
    const ids = picked.rows.map((row) => row.id);
    site = picked.rows[0]?.site;
    images = await unusedImages(client, [...new Set(picked.rows.flatMap(rowImageIds))], ids);
    await client.query("DELETE FROM blog_posts WHERE id = ANY($1::uuid[])", [ids]);
    return { ok: true };
  });
  if (result.ok && site && images.length) {
    try {
      await removeImages(site, images);
    } catch (error) {
      console.error("[studio] blog images left in the bucket:", images, error);
    }
  }
  return result;
}

/** Deletes one draft version (the whole post when it is the only one), with its images. */
export async function deleteBlogVersion(
  pool: Pool,
  groupId: string,
  ref: VersionRef,
  removeImages: RemoveImages,
): Promise<BlogActionResult> {
  return deleteRows(
    pool,
    groupId,
    (rows) => {
      const found = rowOf(rows, ref);
      if ("errors" in found) return found;
      if (found.row.status === "published") {
        return {
          errors: { form: `${Name(ref.locale)} est en ligne : dépubliez-la d’abord.` },
        };
      }
      return { rows: [found.row] };
    },
    removeImages,
  );
}

/** Deletes a post and its images; refused while a version is online. */
export async function deleteBlogPost(
  pool: Pool,
  groupId: string,
  removeImages: RemoveImages,
): Promise<BlogActionResult> {
  return deleteRows(
    pool,
    groupId,
    (rows) => {
      const online = [...rows.values()].filter((row) => row.status === "published");
      if (online.length) {
        return {
          errors: {
            form: "Cet article est en ligne : dépubliez d’abord chacune de ses versions.",
          },
        };
      }
      return { rows: [...rows.values()] };
    },
    removeImages,
  );
}
