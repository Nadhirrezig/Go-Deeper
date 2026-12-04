import type { BlogLocale, BlogSite, BlogSource, BlogStatus } from "@vipgroup/shared";
import type { Pool } from "pg";
import { BLOG_PAGE_SIZE } from "./filter";
import type { BlogListFilter } from "./filter";

/** One language version of a post, as the list shows it. */
export interface BlogVersionSummary {
  id: string;
  locale: BlogLocale;
  status: BlogStatus;
  slug: string;
  title: string;
  /** Online, with saved changes the site does not show yet. */
  pending: boolean;
}

/** A post in the list: its versions (rows sharing `group_id`), French first. */
export interface BlogPostSummary {
  groupId: string;
  site: BlogSite;
  /** Who wrote the first version. */
  source: BlogSource;
  /** The French title when there is a French version, else the English one. */
  title: string;
  /** The latest of the versions' dates (YYYY-MM-DD). */
  date: string;
  /** The latest change to any version (ISO). */
  updatedAt: string;
  versions: BlogVersionSummary[];
}

export interface BlogPostPage {
  posts: BlogPostSummary[];
  /** Posts matching the filters, all pages together. */
  total: number;
}

// One line per post (group); the filters apply to the post, not to each version.
const POSTS = `
  WITH posts AS (
    SELECT group_id,
           min(site) AS site,
           (array_agg(source ORDER BY created_at, locale))[1] AS source,
           max(date)::text AS date,
           max(updated_at) AS updated_at,
           bool_or(status = 'published') AS has_published,
           bool_or(status = 'draft') AS has_draft,
           json_agg(json_build_object('id', id, 'locale', locale, 'status', status,
                                      'slug', slug, 'title', title,
                                      'pending', pending IS NOT NULL)
                    ORDER BY locale = 'fr' DESC, locale) AS versions
      FROM blog_posts
     GROUP BY group_id
  )`;

const WHERE = `
  WHERE ($1::text IS NULL OR site = $1)
    AND ($2::text IS NULL OR ($2 = 'published' AND has_published) OR ($2 = 'draft' AND has_draft))
    AND ($3::text IS NULL OR source = $3)`;

interface PostRow {
  group_id: string;
  site: BlogSite;
  source: BlogSource;
  date: string;
  updated_at: Date;
  versions: BlogVersionSummary[];
}

/** One page of posts, most recently changed first. */
export async function listBlogPosts(pool: Pool, filter: BlogListFilter): Promise<BlogPostPage> {
  const params = [filter.site ?? null, filter.status ?? null, filter.source ?? null];
  const [rows, count] = await Promise.all([
    pool.query<PostRow>(
      `${POSTS} SELECT group_id, site, source, date, updated_at, versions FROM posts ${WHERE}
        ORDER BY updated_at DESC, group_id LIMIT $4 OFFSET $5`,
      [...params, BLOG_PAGE_SIZE, (filter.page - 1) * BLOG_PAGE_SIZE],
    ),
    pool.query<{ total: number }>(
      `${POSTS} SELECT count(*)::int AS total FROM posts ${WHERE}`,
      params,
    ),
  ]);
  return {
    posts: rows.rows.map((row) => ({
      groupId: row.group_id,
      site: row.site,
      source: row.source,
      title: row.versions[0]?.title ?? "",
      date: row.date,
      updatedAt: row.updated_at.toISOString(),
      versions: row.versions,
    })),
    total: count.rows[0]?.total ?? 0,
  };
}
