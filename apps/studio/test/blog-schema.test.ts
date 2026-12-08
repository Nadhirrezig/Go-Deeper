import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  BLOG_CONTENT_FORMATS,
  BLOG_LOCALES,
  BLOG_SITES,
  BLOG_SOURCES,
  BLOG_STATUSES,
} from "@vipgroup/shared";
import {
  BLOG_MIGRATIONS,
  blogMigrationPlan,
  blogPostCounts,
  migrateBlog,
} from "../lib/blog/schema";

/**
 * The shared blog table, tested on a real server when TEST_DATABASE_URL is set (see
 * postgres-library.test.ts for a one-line Docker server), skipped otherwise. Each test starts from
 * an empty schema of its own, holding the table as vipvisa.tn created it.
 */
const url = process.env.TEST_DATABASE_URL;
const SCHEMA = "vgf_blog_test";
let pool: Pool;

/** vipvisa.tn's table before Module 1 (columns as Neon reported them); `key` is how slug is kept unique. */
async function legacyTable(key = "PRIMARY KEY (slug)"): Promise<void> {
  await pool.query(`
    CREATE TABLE blog_posts (
      slug varchar NOT NULL,
      title varchar NOT NULL,
      description varchar NOT NULL,
      labels jsonb NOT NULL DEFAULT '[]'::jsonb,
      content text NOT NULL,
      author varchar NOT NULL,
      date date NOT NULL,
      read_time varchar NOT NULL,
      created_at timestamptz DEFAULT now()
      ${key ? `, ${key}` : ""}
    )`);
}

/** Exactly vipvisa.tn's INSERT (src/lib/blog.ts, createBlogPost). */
async function vipvisaInsert(slug: string, date = "2026-11-30"): Promise<void> {
  await pool.query(
    `INSERT INTO blog_posts (slug, title, description, labels, content, author, date, read_time)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8)`,
    [
      slug,
      `Title ${slug}`,
      "A description",
      JSON.stringify(["Schengen"]),
      "First paragraph.\n\nSecond.",
      "VIP VISA Editorial",
      date,
      "4 min read",
    ],
  );
}

/** Exactly vipvisa.tn's list query (src/lib/blog.ts, getAllBlogPosts). */
const vipvisaSelect = () =>
  pool.query(`SELECT slug, title, description, labels, content, author, date, read_time
              FROM blog_posts ORDER BY date DESC`);

/** A row as the studio will write it; `columns` override the base values. */
async function insertPost(columns: Record<string, unknown>): Promise<void> {
  const row: Record<string, unknown> = {
    slug: "a-post",
    title: "A post",
    description: "A description",
    content: "<p>Hello</p>",
    author: "VIP Group",
    date: "2026-12-01",
    read_time: "1 min read",
    site: "goexperience",
    locale: "fr",
    status: "draft",
    source: "studio",
    content_format: "html",
    ...columns,
  };
  const names = Object.keys(row);
  await pool.query(
    `INSERT INTO blog_posts (${names.join(", ")})
     VALUES (${names.map((_, i) => `$${i + 1}`).join(", ")})`,
    Object.values(row),
  );
}

const pgError = (code: string) => expect.objectContaining({ code });

/** Every migration's version, in order: what a first run applies. */
const ALL = BLOG_MIGRATIONS.map((m) => m.version);

/** The database as B1 left it: migration 1 only, recorded. */
async function migrateToB1(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(BLOG_MIGRATIONS[0]!.sql);
    await client.query(
      "CREATE TABLE blog_schema_migrations (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    await client.query("INSERT INTO blog_schema_migrations (version) VALUES (1)");
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

describe("blog migrations list", () => {
  it("numbers its migrations 1, 2, 3… in order", () => {
    expect(BLOG_MIGRATIONS.map((m) => m.version)).toEqual(
      BLOG_MIGRATIONS.map((_, index) => index + 1),
    );
  });
});

describe.skipIf(!url)("shared blog table (PostgreSQL)", () => {
  beforeAll(() => {
    pool = new Pool({ connectionString: url, options: `-c search_path=${SCHEMA}` });
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool.query(`CREATE SCHEMA ${SCHEMA}`);
  });

  it("turns vipvisa's rows into published English vipvisa posts", async () => {
    await legacyTable();
    await vipvisaInsert("first", "2026-11-01");
    await pool.query(
      `INSERT INTO blog_posts (slug, title, description, content, author, date, read_time, created_at)
       VALUES ('no-created-at', 't', 'd', 'c', 'a', '2026-10-15', '1 min read', NULL)`,
    );

    expect(await migrateBlog(pool)).toEqual(ALL);

    const { rows } = await pool.query(
      `SELECT slug, id, group_id, site, locale, status, source, content_format, cover_image,
              created_at, updated_at, published_at, date::text AS date
         FROM blog_posts ORDER BY slug`,
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({
        site: "vipvisa",
        locale: "en",
        status: "published",
        source: "n8n",
        content_format: "text",
        cover_image: null,
      });
      expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(row.group_id).toMatch(/^[0-9a-f-]{36}$/);
      expect(row.created_at).toBeInstanceOf(Date);
      expect(row.updated_at).toEqual(row.created_at);
      expect(row.published_at).toEqual(row.created_at);
    }
    expect(new Set(rows.map((r) => r.id)).size).toBe(2);
    expect(new Set(rows.map((r) => r.group_id)).size).toBe(2);
    // A row without created_at gets its date.
    const missing = rows.find((r) => r.slug === "no-created-at")!;
    const { rows: midnight } = await pool.query<{ at: Date }>(
      "SELECT '2026-10-15'::date::timestamptz AS at",
    );
    expect(missing.created_at).toEqual(midnight[0]!.at);
  });

  it("applies each migration once", async () => {
    await legacyTable();
    expect(await blogMigrationPlan(pool)).toEqual({
      applied: [],
      pending: BLOG_MIGRATIONS.map(({ version, description }) => ({ version, description })),
    });
    expect(await migrateBlog(pool)).toEqual(ALL);
    expect(await migrateBlog(pool)).toEqual([]);
    expect(await blogMigrationPlan(pool)).toEqual({ applied: ALL, pending: [] });
  });

  it("keeps vipvisa.tn's own INSERT and SELECT working", async () => {
    await legacyTable();
    await vipvisaInsert("before");
    await migrateBlog(pool);
    await vipvisaInsert("after", "2026-12-02");

    const { rows } = await vipvisaSelect();
    expect(rows.map((r) => r.slug)).toEqual(["after", "before"]);
    expect(rows[0]).toMatchObject({ labels: ["Schengen"], read_time: "4 min read" });
    const { rows: added } = await pool.query(
      "SELECT site, locale, status, source FROM blog_posts WHERE slug = 'after'",
    );
    expect(added[0]).toEqual({ site: "vipvisa", locale: "en", status: "published", source: "n8n" });
    // The same slug again is still refused, as vipvisa.tn expects.
    await expect(vipvisaInsert("after")).rejects.toEqual(pgError("23505"));
  });

  it("makes a slug unique per site and language", async () => {
    await legacyTable();
    await vipvisaInsert("visa-guide");
    await migrateBlog(pool);

    await insertPost({ slug: "visa-guide", site: "goexperience", locale: "en" });
    await insertPost({ slug: "visa-guide", site: "vipvisa", locale: "fr" });
    await expect(insertPost({ slug: "visa-guide", site: "vipvisa", locale: "en" })).rejects.toEqual(
      pgError("23505"),
    );
  });

  it("holds one version per language for a post", async () => {
    await migrateBlog(pool);
    const groupId = "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11";
    await insertPost({ slug: "fr-version", locale: "fr", group_id: groupId });
    await insertPost({ slug: "en-version", locale: "en", group_id: groupId });
    await expect(
      insertPost({ slug: "second-fr", locale: "fr", group_id: groupId }),
    ).rejects.toEqual(pgError("23505"));
  });

  it("accepts the shared lists' values and nothing else", async () => {
    await migrateBlog(pool);
    const lists: [string, readonly string[]][] = [
      ["site", BLOG_SITES],
      ["locale", BLOG_LOCALES],
      ["status", BLOG_STATUSES],
      ["source", BLOG_SOURCES],
      ["content_format", BLOG_CONTENT_FORMATS],
    ];
    for (const [column, values] of lists) {
      for (const value of values) {
        // A fresh group and slug each time: only the column under test varies.
        await insertPost({ [column]: value, slug: `${column}-${value}` });
      }
      await expect(insertPost({ [column]: "other", slug: `${column}-other` })).rejects.toEqual(
        pgError("23514"),
      );
    }
  });

  it("replaces a unique index on slug as well as a key", async () => {
    await legacyTable("");
    await pool.query("CREATE UNIQUE INDEX blog_posts_slug_idx ON blog_posts (slug)");
    await vipvisaInsert("shared-slug");
    await migrateBlog(pool);
    await insertPost({ slug: "shared-slug", site: "vipdestinations" });
  });

  it("stops on a key it does not expect and changes nothing", async () => {
    await legacyTable("PRIMARY KEY (slug), UNIQUE (title)");
    await vipvisaInsert("kept");

    await expect(migrateBlog(pool)).rejects.toThrow(/unexpected key/);

    const { rows } = await pool.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = 'blog_posts' AND column_name = 'site'`,
      [SCHEMA],
    );
    expect(rows).toEqual([]);
    expect(await blogMigrationPlan(pool)).toMatchObject({ applied: [] });
    expect((await vipvisaSelect()).rows.map((r) => r.slug)).toEqual(["kept"]);
  });

  it("dates the posts vipvisa.tn's API added between B1 and B2 (migration 2)", async () => {
    await legacyTable();
    await vipvisaInsert("before-b1");
    await migrateToB1();
    await vipvisaInsert("between"); // the API before B2: published, no published_at
    await insertPost({ slug: "a-draft", status: "draft" });
    const { rows: before } = await pool.query<{ published_at: Date }>(
      "SELECT published_at FROM blog_posts WHERE slug = 'before-b1'",
    );

    expect(await migrateBlog(pool)).toEqual([2, 3, 4]);

    const { rows } = await pool.query(
      `SELECT slug, published_at, created_at FROM blog_posts ORDER BY slug`,
    );
    const bySlug = Object.fromEntries(rows.map((r) => [r.slug, r]));
    expect(bySlug.between.published_at).toEqual(bySlug.between.created_at);
    expect(bySlug["a-draft"].published_at).toBeNull();
    expect(bySlug["before-b1"].published_at).toEqual(before[0]!.published_at);
  });

  it("adds the pending column, empty, that vipvisa.tn never reads (migration 3)", async () => {
    await legacyTable();
    await vipvisaInsert("kept");
    await migrateBlog(pool);
    const { rows } = await pool.query("SELECT pending FROM blog_posts");
    expect(rows).toEqual([{ pending: null }]);
    expect((await vipvisaSelect()).rows.map((r) => r.slug)).toEqual(["kept"]);
  });

  it("adds the table of unused photos, beside blog_posts (migration 4)", async () => {
    await legacyTable();
    await vipvisaInsert("kept");
    await migrateBlog(pool);
    const note = (site: string) =>
      pool.query("INSERT INTO blog_unused_images (group_id, image_id, site) VALUES ($1, $2, $3)", [
        "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a99",
        "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11",
        site,
      ]);
    await note("vipvisa");
    await expect(note("vipvisa")).rejects.toThrow(/duplicate key/);
    await expect(note("ailleurs")).rejects.toThrow(/check constraint/);
    expect((await vipvisaSelect()).rows.map((r) => r.slug)).toEqual(["kept"]);
  });

  it("creates the table in an empty database", async () => {
    expect(await blogPostCounts(pool)).toBeNull();
    expect(await migrateBlog(pool)).toEqual(ALL);
    expect(await blogPostCounts(pool)).toEqual([]);
  });

  it("counts posts before and after the migration", async () => {
    await legacyTable();
    await vipvisaInsert("one");
    await vipvisaInsert("two");
    expect(await blogPostCounts(pool)).toEqual([
      { site: "vipvisa", locale: "en", status: "published", posts: 2 },
    ]);
    await migrateBlog(pool);
    await insertPost({ slug: "draft", site: "goexperience", locale: "fr", status: "draft" });
    expect(await blogPostCounts(pool)).toEqual([
      { site: "goexperience", locale: "fr", status: "draft", posts: 1 },
      { site: "vipvisa", locale: "en", status: "published", posts: 2 },
    ]);
  });
});
