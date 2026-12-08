import { randomUUID } from "node:crypto";
import { slugify } from "@vipgroup/shared";
import type { BlogLocale, BlogPendingChanges, BlogPost, BlogSite } from "@vipgroup/shared";
import type { Pool, PoolClient } from "pg";
import { BLOG_AUTHOR, versionName } from "./draft";
import type { BlogDraftErrors, BlogPostDraft, SaveBlogResult, SavedBlogVersion } from "./draft";
import { cleanBlogHtml, onlineHtml, readTime, textToHtml } from "./html";
import { coverToSite, toSiteImages } from "./images";
import { noteUnusedImages, rowImages } from "./unused-images";

/** A post and all its versions (French first), as the editor opens it. */
export interface BlogPostGroup {
  groupId: string;
  site: BlogSite;
  versions: BlogPost[];
}

/** A row of blog_posts as the studio reads it (POST_COLUMNS). */
export interface PostRow {
  id: string;
  group_id: string;
  site: BlogPost["site"];
  locale: BlogPost["locale"];
  status: BlogPost["status"];
  source: BlogPost["source"];
  slug: string;
  title: string;
  description: string;
  labels: string[] | null;
  content: string;
  content_format: BlogPost["contentFormat"];
  author: string;
  date: string;
  read_time: string;
  cover_image: string | null;
  created_at: Date;
  updated_at: Date;
  published_at: Date | null;
  pending: BlogPendingChanges | null;
}

export const POST_COLUMNS = `id, group_id, site, locale, status, source, slug, title, description,
  labels, content, content_format, author, date::text AS date, read_time, cover_image, created_at,
  updated_at, published_at, pending`;
const COLUMNS = POST_COLUMNS;

/** The live content of a row as the editor's HTML (n8n's text becomes paragraphs). */
export const liveHtml = (row: Pick<PostRow, "content" | "content_format">) =>
  row.content_format === "text" ? cleanBlogHtml(textToHtml(row.content)) : row.content;

export function rowToPost(row: PostRow): BlogPost {
  return {
    id: row.id,
    groupId: row.group_id,
    site: row.site,
    locale: row.locale,
    status: row.status,
    source: row.source,
    slug: row.slug,
    title: row.title,
    description: row.description,
    labels: Array.isArray(row.labels) ? row.labels : [],
    content: row.content,
    contentFormat: row.content_format,
    author: row.author,
    date: row.date,
    readTime: row.read_time,
    coverImage: row.cover_image,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    publishedAt: row.published_at?.toISOString() ?? null,
    pending: row.pending ?? null,
  };
}

/** The post with this group id, or null. */
export async function getBlogPostGroup(pool: Pool, groupId: string): Promise<BlogPostGroup | null> {
  if (!/^[0-9a-f-]{36}$/i.test(groupId)) return null;
  const { rows } = await pool.query<PostRow>(
    `SELECT ${COLUMNS} FROM blog_posts WHERE group_id = $1 ORDER BY locale = 'fr' DESC, locale`,
    [groupId],
  );
  if (!rows.length) return null;
  return { groupId, site: rows[0]!.site, versions: rows.map(rowToPost) };
}

const fail = (errors: BlogDraftErrors): SaveBlogResult => ({ ok: false, errors });

/** Longest slug the studio makes, leaving room for "-2", "-3"… within the sites' 120. */
const SLUG_BASE_MAX = 110;

/**
 * The slug of a draft version, made from its title (the team never types one): the title in
 * lowercase without accents, or "article", followed by "-2", "-3"… when another post of the same
 * site and language already uses it.
 */
async function freeSlug(
  client: PoolClient,
  site: BlogSite,
  locale: BlogLocale,
  groupId: string,
  title: string,
): Promise<string> {
  const base = slugify(title).slice(0, SLUG_BASE_MAX).replace(/-+$/, "") || "article";
  // Slugs hold only a-z, 0-9 and dashes: no LIKE wildcard can appear in `base`.
  const { rows } = await client.query<{ slug: string }>(
    `SELECT slug FROM blog_posts
      WHERE site = $1 AND locale = $2 AND group_id <> $3 AND (slug = $4 OR slug LIKE $5)`,
    [site, locale, groupId, base, `${base}-%`],
  );
  const taken = new Set(rows.map((row) => row.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

/** A unique key refused the write: two saves raced for the same slug or language. */
const isUniqueViolation = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "23505";

/**
 * Saves a checked draft (checkBlogDraft) in one transaction: updates the versions that exist
 * (unchanged since they were loaded) and adds the new ones as studio drafts. A draft's slug is
 * made from its title (freeSlug) until the version is first published; then it never changes. An
 * online version is not touched: its changes go to `pending`, shown on the site only once
 * published (none when they equal what is online). Content is cleaned and stored as HTML; the
 * author is BLOG_AUTHOR. The images the post stops using (and the editor's uploads it does not
 * hold) are noted, deleted at its next confirmed action (unused-images.ts). A save that raced
 * another one is tried again (twice at most), so a slug taken meanwhile simply gets the next number.
 */
export async function saveBlogPostDraft(
  pool: Pool,
  draft: BlogPostDraft,
  newId: () => string = randomUUID,
): Promise<SaveBlogResult> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await saveOnce(pool, draft, newId);
    } catch (error) {
      if (!isUniqueViolation(error) || attempt === 3) throw error;
    }
  }
}

async function saveOnce(
  pool: Pool,
  draft: BlogPostDraft,
  newId: () => string,
): Promise<SaveBlogResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const groupId = draft.groupId ?? newId();
    let site = draft.site;
    const existing = new Map<string, PostRow>();
    if (draft.groupId) {
      const { rows } = await client.query<PostRow>(
        `SELECT ${COLUMNS} FROM blog_posts WHERE group_id = $1 FOR UPDATE`,
        [draft.groupId],
      );
      if (!rows.length) {
        await client.query("ROLLBACK");
        return fail({ form: "Cet article n’existe plus (supprimé entre-temps ?)." });
      }
      site = rows[0]!.site; // a post never changes site
      for (const row of rows) existing.set(row.locale, row);
    }

    // What the post shows now: the images it stops using are noted at the end (unused-images.ts).
    const before = rowImages(existing.values());
    for (const version of draft.versions) {
      const row = existing.get(version.locale);
      if (!row) continue;
      if (version.id !== row.id || version.updatedAt !== row.updated_at.toISOString()) {
        await client.query("ROLLBACK");
        return fail({
          form: `${capitalize(versionName(version.locale))} a été modifiée entre-temps (ailleurs ?) : rechargez la page, vos changements ne sont pas enregistrés.`,
        });
      }
    }

    // Images: the studio's addresses become the site's (any other image is dropped by cleaning).
    const setCover = draft.coverImage !== undefined;
    const cover = coverToSite(draft.coverImage, site);
    const saved: SavedBlogVersion[] = [];
    for (const version of draft.versions) {
      const content = cleanBlogHtml(toSiteImages(version.content, site));
      const row = existing.get(version.locale);
      if (row?.status === "published") {
        const changes: BlogPendingChanges = {
          title: version.title,
          description: version.description,
          labels: version.labels,
          content,
          date: version.date,
          readTime: readTime(content, version.locale),
          coverImage: setCover ? cover : (row.pending?.coverImage ?? row.cover_image),
        };
        const pending = !sameAsLive(row, changes);
        const { rows } = await client.query<{ id: string; updated_at: Date }>(
          `UPDATE blog_posts SET pending = $2::jsonb, updated_at = now() WHERE id = $1
           RETURNING id, updated_at`,
          [row.id, pending ? JSON.stringify(changes) : null],
        );
        saved.push({
          locale: version.locale,
          id: rows[0]!.id,
          updatedAt: rows[0]!.updated_at.toISOString(),
          pending,
        });
        continue;
      }
      // Once published, a version keeps its address (shared links), even back as a draft.
      const slug = row?.published_at
        ? row.slug
        : await freeSlug(client, site, version.locale, groupId, version.title);
      const values = [
        slug,
        version.title,
        version.description,
        JSON.stringify(version.labels),
        content,
        version.date,
        readTime(content, version.locale),
      ];
      let result;
      if (row) {
        result = await client.query<{ id: string; updated_at: Date }>(
          `UPDATE blog_posts
              SET slug = $2, title = $3, description = $4, labels = $5::jsonb, content = $6,
                  content_format = 'html', date = $7, read_time = $8, author = $9,
                  cover_image = CASE WHEN $10::boolean THEN $11 ELSE cover_image END,
                  updated_at = now()
            WHERE id = $1
        RETURNING id, updated_at`,
          [row.id, ...values, BLOG_AUTHOR, setCover, cover],
        );
      } else {
        result = await client.query<{ id: string; updated_at: Date }>(
          `INSERT INTO blog_posts (slug, title, description, labels, content, date, read_time,
                                   author, id, group_id, site, locale, cover_image, status,
                                   source, content_format)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'draft',
                   'studio', 'html')
           RETURNING id, updated_at`,
          [...values, BLOG_AUTHOR, newId(), groupId, site, version.locale, cover],
        );
      }
      const { id, updated_at } = result.rows[0]!;
      saved.push({
        locale: version.locale,
        id,
        updatedAt: updated_at.toISOString(),
        pending: false,
      });
    }
    await noteUnusedImages(client, groupId, before, draft.uploads);
    await client.query("COMMIT");
    return { ok: true, groupId, versions: saved };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * True when saved changes would show exactly what is online: nothing is pending then. Title and
 * description are compared trimmed, as the editor sends them (n8n's may end with a space); the
 * content as it would go online (template hints aside).
 */
function sameAsLive(row: PostRow, changes: BlogPendingChanges): boolean {
  return (
    changes.title === row.title.trim() &&
    changes.description === row.description.trim() &&
    JSON.stringify(changes.labels) === JSON.stringify(row.labels ?? []) &&
    onlineHtml(changes.content) === liveHtml(row) &&
    changes.date === row.date &&
    changes.coverImage === row.cover_image
  );
}
