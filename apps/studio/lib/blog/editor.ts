import { randomUUID } from "node:crypto";
import type { BlogPost, BlogSite } from "@vipgroup/shared";
import type { Pool } from "pg";
import { BLOG_AUTHOR, versionName } from "./draft";
import type { BlogDraftErrors, BlogPostDraft, SaveBlogResult, SavedBlogVersion } from "./draft";
import { cleanBlogHtml, readTime } from "./html";

/** A post and all its versions (French first), as the editor opens it. */
export interface BlogPostGroup {
  groupId: string;
  site: BlogSite;
  versions: BlogPost[];
}

interface PostRow {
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
}

const COLUMNS = `id, group_id, site, locale, status, source, slug, title, description, labels,
  content, content_format, author, date::text AS date, read_time, cover_image, created_at,
  updated_at, published_at`;

function rowToPost(row: PostRow): BlogPost {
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

/**
 * Saves a checked draft (checkBlogDraft) in one transaction: updates the versions that exist (drafts
 * only, unchanged since they were loaded) and adds the new ones as studio drafts. Content is
 * cleaned and stored as HTML; the author is BLOG_AUTHOR.
 */
export async function saveBlogPostDraft(
  pool: Pool,
  draft: BlogPostDraft,
  newId: () => string = randomUUID,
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

    for (const version of draft.versions) {
      const row = existing.get(version.locale);
      if (!row) continue;
      if (row.status === "published") {
        await client.query("ROLLBACK");
        return fail({
          form: `${capitalize(versionName(version.locale))} est en ligne : elle ne peut pas être modifiée ici pour l’instant.`,
        });
      }
      if (version.id !== row.id || version.updatedAt !== row.updated_at.toISOString()) {
        await client.query("ROLLBACK");
        return fail({
          form: `${capitalize(versionName(version.locale))} a été modifiée entre-temps (ailleurs ?) : rechargez la page, vos changements ne sont pas enregistrés.`,
        });
      }
    }

    // A slug is unique per site and language: say which one clashes rather than fail on the key.
    const { rows: clashes } = await client.query<{ locale: "fr" | "en" }>(
      `SELECT locale FROM blog_posts
        WHERE site = $1 AND group_id <> $2
          AND (locale, slug) IN (SELECT * FROM unnest($3::text[], $4::text[]))`,
      [site, groupId, draft.versions.map((v) => v.locale), draft.versions.map((v) => v.slug)],
    );
    if (clashes.length) {
      await client.query("ROLLBACK");
      const versions: NonNullable<BlogDraftErrors["versions"]> = {};
      for (const clash of clashes) {
        versions[clash.locale] = { slug: "Ce lien est déjà pris par un autre article de ce site." };
      }
      return fail({ versions });
    }

    const saved: SavedBlogVersion[] = [];
    for (const version of draft.versions) {
      const content = cleanBlogHtml(version.content);
      const values = [
        version.slug,
        version.title,
        version.description,
        JSON.stringify(version.labels),
        content,
        version.date,
        readTime(content, version.locale),
      ];
      const row = existing.get(version.locale);
      let result;
      if (row) {
        result = await client.query<{ id: string; updated_at: Date }>(
          `UPDATE blog_posts
              SET slug = $2, title = $3, description = $4, labels = $5::jsonb, content = $6,
                  content_format = 'html', date = $7, read_time = $8, author = $9,
                  updated_at = now()
            WHERE id = $1
        RETURNING id, updated_at`,
          [row.id, ...values, BLOG_AUTHOR],
        );
      } else {
        result = await client.query<{ id: string; updated_at: Date }>(
          `INSERT INTO blog_posts (slug, title, description, labels, content, date, read_time,
                                   author, id, group_id, site, locale, status, source,
                                   content_format)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12, 'draft', 'studio',
                   'html')
           RETURNING id, updated_at`,
          [...values, BLOG_AUTHOR, newId(), groupId, site, version.locale],
        );
      }
      const { id, updated_at } = result.rows[0]!;
      saved.push({ locale: version.locale, id, updatedAt: updated_at.toISOString() });
    }
    await client.query("COMMIT");
    return { ok: true, groupId, versions: saved };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    // Two saves at once with the same slug: the key catches what the check above could not.
    if (error instanceof Error && "code" in error && error.code === "23505") {
      return fail({
        form: "Ce lien vient d’être pris par un autre article : changez-le et réessayez.",
      });
    }
    throw error;
  } finally {
    client.release();
  }
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
