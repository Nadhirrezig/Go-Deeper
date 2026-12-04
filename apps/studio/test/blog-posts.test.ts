import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BLOG_PAGE_SIZE, parseBlogFilter } from "../lib/blog/filter";
import { listBlogPosts } from "../lib/blog/posts";
import { migrateBlog } from "../lib/blog/schema";

/**
 * The studio's blog list, on a real server when TEST_DATABASE_URL is set (see
 * postgres-library.test.ts), skipped otherwise. Each test starts from an empty migrated table.
 */
const url = process.env.TEST_DATABASE_URL;
const SCHEMA = "vgf_blog_list_test";
let pool: Pool;

let n = 0;
/** A row of blog_posts; `columns` override the base values. */
async function row(columns: Record<string, unknown>): Promise<void> {
  n++;
  const values: Record<string, unknown> = {
    slug: `post-${n}`,
    title: `Post ${n}`,
    description: "d",
    content: "c",
    author: "a",
    date: "2026-11-01",
    read_time: "1 min read",
    site: "vipvisa",
    locale: "en",
    status: "published",
    source: "n8n",
    content_format: "text",
    ...columns,
  };
  const names = Object.keys(values);
  await pool.query(
    `INSERT INTO blog_posts (${names.join(", ")})
     VALUES (${names.map((_, i) => `$${i + 1}`).join(", ")})`,
    Object.values(values),
  );
}

const GROUP = "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11";
const list = (params: Record<string, string> = {}) => listBlogPosts(pool, parseBlogFilter(params));
const titles = async (params: Record<string, string> = {}) =>
  (await list(params)).posts.map((p) => p.title);

describe.skipIf(!url)("blog list (PostgreSQL)", () => {
  beforeAll(() => {
    pool = new Pool({ connectionString: url, options: `-c search_path=${SCHEMA}` });
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool.query(`CREATE SCHEMA ${SCHEMA}`);
    await migrateBlog(pool);
  });

  it("shows a post's two versions as one line, French first", async () => {
    await row({
      group_id: GROUP,
      locale: "en",
      title: "Visa guide",
      status: "published",
      source: "n8n",
      pending: JSON.stringify({ title: "Visa guide 2027" }),
      date: "2026-11-02",
      created_at: "2026-11-02T10:00:00Z",
      updated_at: "2026-11-02T10:00:00Z",
    });
    await row({
      group_id: GROUP,
      locale: "fr",
      title: "Guide visa",
      status: "draft",
      source: "studio",
      date: "2026-11-05",
      created_at: "2026-11-05T10:00:00Z",
      updated_at: "2026-11-06T08:30:00Z",
    });

    const { posts, total } = await list();
    expect(total).toBe(1);
    expect(posts[0]).toMatchObject({
      groupId: GROUP,
      site: "vipvisa",
      source: "n8n", // the first version's
      title: "Guide visa",
      date: "2026-11-05",
      updatedAt: "2026-11-06T08:30:00.000Z",
    });
    expect(posts[0]!.versions.map((v) => [v.locale, v.status, v.title, v.pending])).toEqual([
      ["fr", "draft", "Guide visa", false],
      ["en", "published", "Visa guide", true], // changes saved, not published yet
    ]);
  });

  it("filters by site and by source", async () => {
    await row({ title: "Visa", site: "vipvisa", source: "n8n" });
    await row({ title: "Trip", site: "goexperience", source: "studio" });
    await row({ title: "Event", site: "vipdestinations", source: "studio" });

    expect(await titles({ site: "goexperience" })).toEqual(["Trip"]);
    expect((await titles({ source: "studio" })).sort()).toEqual(["Event", "Trip"]);
    expect(await titles({ site: "vipvisa", source: "studio" })).toEqual([]);
  });

  it("finds a post by any of its versions' status", async () => {
    await row({ group_id: GROUP, locale: "en", title: "Mixed", status: "published" });
    await row({ group_id: GROUP, locale: "fr", title: "Mixte", status: "draft" });
    await row({ title: "Draft only", status: "draft" });
    await row({ title: "Online only", status: "published" });

    expect((await titles({ status: "draft" })).sort()).toEqual(["Draft only", "Mixte"]);
    expect((await titles({ status: "published" })).sort()).toEqual(["Mixte", "Online only"]);
  });

  it("lists the most recently changed first, one page at a time", async () => {
    for (let i = 0; i < BLOG_PAGE_SIZE + 3; i++) {
      const at = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
      await row({ title: `T${i}`, created_at: at, updated_at: at });
    }
    const first = await list();
    expect(first.total).toBe(BLOG_PAGE_SIZE + 3);
    expect(first.posts).toHaveLength(BLOG_PAGE_SIZE);
    expect(first.posts[0]!.title).toBe(`T${BLOG_PAGE_SIZE + 2}`);

    const second = await list({ page: "2" });
    expect(second.posts.map((p) => p.title)).toEqual(["T2", "T1", "T0"]);
    expect(second.total).toBe(BLOG_PAGE_SIZE + 3);

    const beyond = await list({ page: "9" });
    expect(beyond).toEqual({ posts: [], total: BLOG_PAGE_SIZE + 3 });
  });
});
