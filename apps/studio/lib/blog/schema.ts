import type { Pool } from "pg";

/**
 * The shared blog table `blog_posts`, in vipvisa's Neon database (Module 1). vipvisa.tn reads it
 * live, so migrations run only by hand (`pnpm blog:migrate --apply`), each once, in order, inside a
 * transaction, recorded in `blog_schema_migrations`. Append new migrations; never edit one that has
 * shipped.
 *
 * This file is also run directly by Node (scripts/blog-migrate.mjs, type stripping): keep it free
 * of runtime imports and of TypeScript-only syntax such as enums.
 */
export const BLOG_MIGRATIONS: readonly { version: number; description: string; sql: string }[] = [
  {
    version: 1,
    description:
      "blog_posts becomes shared: site, locale, status, source, ids and dates; a slug is unique per site and language",
    sql: `
      -- Wait at most 10 s for vipvisa.tn's queries to let go of the table, rather than queue them.
      SET LOCAL lock_timeout = '10s';

      -- The table as vipvisa.tn created it (a fresh database starts from the same point).
      CREATE TABLE IF NOT EXISTS blog_posts (
        slug varchar PRIMARY KEY,
        title varchar NOT NULL,
        description varchar NOT NULL,
        labels jsonb NOT NULL DEFAULT '[]'::jsonb,
        content text NOT NULL,
        author varchar NOT NULL,
        date date NOT NULL,
        read_time varchar NOT NULL,
        created_at timestamptz DEFAULT now()
      );

      -- A slug alone is no longer unique (the same slug may exist on another site or in the other
      -- language): drop the keys on slug. Any other key is unexpected: stop, change nothing.
      DO $$
      DECLARE
        slug_column smallint;
        k record;
      BEGIN
        SELECT attnum INTO slug_column FROM pg_attribute
         WHERE attrelid = 'blog_posts'::regclass AND attname = 'slug';
        FOR k IN
          SELECT conname, conkey FROM pg_constraint
           WHERE conrelid = 'blog_posts'::regclass AND contype IN ('p', 'u')
        LOOP
          IF k.conkey <> ARRAY[slug_column] THEN
            RAISE EXCEPTION 'blog_posts: unexpected key "%", only keys on slug are replaced', k.conname;
          END IF;
          EXECUTE format('ALTER TABLE blog_posts DROP CONSTRAINT %I', k.conname);
        END LOOP;
        FOR k IN
          -- indkey is a zero-based list of column numbers.
          SELECT indexrelid::regclass AS name,
                 indnatts = 1 AND indkey[0] = slug_column
                   AND indexprs IS NULL AND indpred IS NULL AS on_slug
            FROM pg_index
           WHERE indrelid = 'blog_posts'::regclass AND indisunique
        LOOP
          IF NOT k.on_slug THEN
            RAISE EXCEPTION 'blog_posts: unexpected unique index %, only indexes on slug are replaced', k.name;
          END IF;
          EXECUTE format('DROP INDEX %s', k.name);
        END LOOP;
      END $$;

      -- The defaults describe the rows that exist (vipvisa, English, online, written by n8n) and
      -- keep vipvisa.tn's own INSERT working until B2. The studio always sets every column.
      ALTER TABLE blog_posts
        ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid(),
        ADD COLUMN group_id uuid NOT NULL DEFAULT gen_random_uuid(),
        ADD COLUMN site text NOT NULL DEFAULT 'vipvisa',
        ADD COLUMN locale text NOT NULL DEFAULT 'en',
        ADD COLUMN status text NOT NULL DEFAULT 'published',
        ADD COLUMN source text NOT NULL DEFAULT 'n8n',
        ADD COLUMN content_format text NOT NULL DEFAULT 'text',
        ADD COLUMN cover_image text,
        ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
        ADD COLUMN published_at timestamptz;

      UPDATE blog_posts SET created_at = date::timestamptz WHERE created_at IS NULL;
      ALTER TABLE blog_posts ALTER COLUMN created_at SET NOT NULL;
      UPDATE blog_posts SET updated_at = created_at, published_at = created_at;

      ALTER TABLE blog_posts
        ADD CONSTRAINT blog_posts_pkey PRIMARY KEY (id),
        ADD CONSTRAINT blog_posts_site_locale_slug_key UNIQUE (site, locale, slug),
        ADD CONSTRAINT blog_posts_group_id_locale_key UNIQUE (group_id, locale),
        ADD CONSTRAINT blog_posts_site_check
          CHECK (site IN ('vipvisa', 'vipdestinations', 'goexperience')),
        ADD CONSTRAINT blog_posts_locale_check CHECK (locale IN ('fr', 'en')),
        ADD CONSTRAINT blog_posts_status_check CHECK (status IN ('draft', 'published')),
        ADD CONSTRAINT blog_posts_source_check CHECK (source IN ('n8n', 'studio')),
        ADD CONSTRAINT blog_posts_content_format_check CHECK (content_format IN ('text', 'html'));

      -- What every site asks: its published posts, newest first.
      CREATE INDEX blog_posts_site_status_date ON blog_posts (site, status, date DESC);
    `,
  },
  {
    version: 2,
    description:
      "published_at for the posts vipvisa.tn's API added before B2 (run once B2 is online there)",
    sql: `
      SET LOCAL lock_timeout = '10s';
      UPDATE blog_posts SET published_at = created_at
       WHERE status = 'published' AND published_at IS NULL;
    `,
  },
  {
    version: 3,
    description: "pending: the unpublished changes of an online version (the sites never read it)",
    sql: `
      SET LOCAL lock_timeout = '10s';
      ALTER TABLE blog_posts ADD COLUMN pending jsonb;
    `,
  },
  {
    version: 4,
    description:
      "blog_unused_images: photos a post stopped using, deleted from R2 at its next confirmed action (the sites never read it)",
    sql: `
      -- A new table: blog_posts is not touched.
      CREATE TABLE blog_unused_images (
        group_id uuid NOT NULL,
        image_id uuid NOT NULL,
        site text NOT NULL
          CONSTRAINT blog_unused_images_site_check
          CHECK (site IN ('vipvisa', 'vipdestinations', 'goexperience')),
        noted_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (group_id, image_id)
      );
      CREATE INDEX blog_unused_images_image_id ON blog_unused_images (image_id);
    `,
  },
];

/** Advisory lock key: two `blog:migrate` runs never overlap. */
export const BLOG_LOCK = 4_101_976;

const CREATE_MIGRATIONS_TABLE = `
  CREATE TABLE IF NOT EXISTS blog_schema_migrations (
    version integer PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`;

export interface BlogMigrationPlan {
  applied: number[];
  pending: { version: number; description: string }[];
}

/** What `migrateBlog` would do, without changing anything. */
export async function blogMigrationPlan(pool: Pool): Promise<BlogMigrationPlan> {
  const exists = await pool.query<{ found: boolean }>(
    "SELECT to_regclass('blog_schema_migrations') IS NOT NULL AS found",
  );
  const done = new Set<number>();
  if (exists.rows[0]?.found) {
    const { rows } = await pool.query<{ version: number }>(
      "SELECT version FROM blog_schema_migrations",
    );
    for (const row of rows) done.add(row.version);
  }
  return {
    applied: [...done].sort((a, b) => a - b),
    pending: BLOG_MIGRATIONS.filter((m) => !done.has(m.version)).map(
      ({ version, description }) => ({ version, description }),
    ),
  };
}

/** Applies the pending migrations, all in one transaction; returns their versions. */
export async function migrateBlog(pool: Pool): Promise<number[]> {
  const client = await pool.connect();
  const applied: number[] = [];
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [BLOG_LOCK]);
    await client.query(CREATE_MIGRATIONS_TABLE);
    const { rows } = await client.query<{ version: number }>(
      "SELECT version FROM blog_schema_migrations",
    );
    const done = new Set(rows.map((row) => row.version));
    for (const migration of BLOG_MIGRATIONS) {
      if (done.has(migration.version)) continue;
      await client.query(migration.sql);
      await client.query("INSERT INTO blog_schema_migrations (version) VALUES ($1)", [
        migration.version,
      ]);
      applied.push(migration.version);
    }
    await client.query("COMMIT");
    return applied;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export interface BlogPostCount {
  site: string;
  locale: string;
  status: string;
  posts: number;
}

/**
 * Rows per site, locale and status once migration 1 is in; before it (no `site` column yet) one
 * line with every row counted under "vipvisa / en / published". Null when there is no table.
 */
export async function blogPostCounts(pool: Pool): Promise<BlogPostCount[] | null> {
  const { rows } = await pool.query<{ table_found: boolean; shared: boolean }>(
    `SELECT to_regclass('blog_posts') IS NOT NULL AS table_found,
            EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name = 'blog_posts' AND column_name = 'site'
                       AND table_schema = ANY (current_schemas(false))) AS shared`,
  );
  if (!rows[0]?.table_found) return null;
  if (!rows[0].shared) {
    const legacy = await pool.query<{ posts: number }>(
      "SELECT count(*)::int AS posts FROM blog_posts",
    );
    return [{ site: "vipvisa", locale: "en", status: "published", posts: legacy.rows[0]!.posts }];
  }
  const counts = await pool.query<BlogPostCount>(
    `SELECT site, locale, status, count(*)::int AS posts
       FROM blog_posts GROUP BY site, locale, status ORDER BY site, locale, status`,
  );
  return counts.rows;
}
