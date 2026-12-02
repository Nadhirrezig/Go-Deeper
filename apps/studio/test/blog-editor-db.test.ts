import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BlogVersionDraft } from "../lib/blog/draft";
import { getBlogPostGroup, saveBlogPostDraft } from "../lib/blog/editor";
import { migrateBlog } from "../lib/blog/schema";

/**
 * Loading and saving a post from the editor, on a real server when TEST_DATABASE_URL is set (see
 * postgres-library.test.ts), skipped otherwise.
 */
const url = process.env.TEST_DATABASE_URL;
const SCHEMA = "vgf_blog_editor_test";
let pool: Pool;

let next = 0;
const ids = () => `00000000-0000-4000-8000-${String(++next).padStart(12, "0")}`;

const fr = (changes: Partial<BlogVersionDraft> = {}): BlogVersionDraft => ({
  locale: "fr",
  title: "Guide du visa",
  slug: "guide-du-visa",
  description: "Tout savoir.",
  labels: ["Schengen"],
  date: "2026-12-02",
  content: "<p>Bonjour <script>x</script><strong>monde</strong></p>",
  ...changes,
});
const en = (changes: Partial<BlogVersionDraft> = {}): BlogVersionDraft =>
  fr({ locale: "en", title: "Visa guide", slug: "visa-guide", ...changes });

/** vipvisa.tn's n8n post, as B2's API writes it. */
async function n8nPost(slug: string, status = "published"): Promise<string> {
  const { rows } = await pool.query<{ group_id: string }>(
    `INSERT INTO blog_posts (slug, title, description, labels, content, author, date, read_time,
                             site, locale, status, source, content_format, published_at)
     VALUES ($1, 'From n8n', 'd', '["Tips"]', 'One.\n\nTwo.', 'VIP VISA Editorial',
             '2026-12-01', '1 min read', 'vipvisa', 'en', $2, 'n8n', 'text',
             CASE WHEN $2 = 'published' THEN now() END)
     RETURNING group_id`,
    [slug, status],
  );
  return rows[0]!.group_id;
}

async function load(groupId: string) {
  const group = await getBlogPostGroup(pool, groupId);
  if (!group) throw new Error("no such post");
  return group;
}

describe.skipIf(!url)("blog editor (PostgreSQL)", () => {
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

  it("creates a post as studio drafts by VIP Group, cleaned and timed", async () => {
    const result = await saveBlogPostDraft(
      pool,
      { site: "goexperience", versions: [fr(), en()] },
      ids,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const group = await load(result.groupId);
    expect(group.site).toBe("goexperience");
    expect(group.versions.map((v) => v.locale)).toEqual(["fr", "en"]);
    expect(group.versions[0]).toMatchObject({
      groupId: result.groupId,
      site: "goexperience",
      status: "draft",
      source: "studio",
      author: "VIP Group",
      title: "Guide du visa",
      slug: "guide-du-visa",
      labels: ["Schengen"],
      date: "2026-12-02",
      content: "<p>Bonjour <strong>monde</strong></p>",
      contentFormat: "html",
      readTime: "1 min de lecture",
      publishedAt: null,
    });
    expect(group.versions[1]!.readTime).toBe("1 min read");
  });

  it("updates a draft loaded unchanged, and refuses one changed since", async () => {
    const created = await saveBlogPostDraft(pool, { site: "vipvisa", versions: [fr()] }, ids);
    if (!created.ok) throw new Error("not saved");
    const loaded = (await load(created.groupId)).versions[0]!;
    const edit = fr({ id: loaded.id, updatedAt: loaded.updatedAt, title: "Nouveau titre" });

    const result = await saveBlogPostDraft(pool, {
      groupId: created.groupId,
      site: "vipvisa",
      versions: [edit],
    });
    const saved = (await load(created.groupId)).versions[0]!;
    expect(saved.title).toBe("Nouveau titre");
    expect(saved.updatedAt > loaded.updatedAt).toBe(true);
    // What the editor needs to save again without reloading.
    expect(result).toEqual({
      ok: true,
      groupId: created.groupId,
      versions: [{ locale: "fr", id: loaded.id, updatedAt: saved.updatedAt }],
    });

    // The same edit again carries the old updatedAt: someone saved in between.
    const again = await saveBlogPostDraft(pool, {
      groupId: created.groupId,
      site: "vipvisa",
      versions: [edit],
    });
    expect(again.ok).toBe(false);
    expect(!again.ok && again.errors.form).toMatch(/modifiée entre-temps/);
  });

  it("adds a French draft to an n8n post and keeps the post's site", async () => {
    const groupId = await n8nPost("from-n8n");
    const result = await saveBlogPostDraft(
      pool,
      { groupId, site: "goexperience", versions: [fr({ slug: "depuis-n8n" })] },
      ids,
    );
    expect(result).toMatchObject({ ok: true, groupId });
    const group = await load(groupId);
    expect(group.versions.map((v) => [v.locale, v.site, v.status, v.source])).toEqual([
      ["fr", "vipvisa", "draft", "studio"],
      ["en", "vipvisa", "published", "n8n"],
    ]);
  });

  it("never changes a published version", async () => {
    const groupId = await n8nPost("online");
    const online = (await load(groupId)).versions[0]!;
    const result = await saveBlogPostDraft(pool, {
      groupId,
      site: "vipvisa",
      versions: [en({ id: online.id, updatedAt: online.updatedAt, slug: "online" })],
    });
    expect(!result.ok && result.errors.form).toMatch(/version anglaise est en ligne/);
    expect((await load(groupId)).versions[0]!.title).toBe("From n8n");
  });

  it("turns an edited n8n text draft into cleaned HTML by VIP Group", async () => {
    const groupId = await n8nPost("n8n-draft", "draft");
    const draft = (await load(groupId)).versions[0]!;
    await saveBlogPostDraft(pool, {
      groupId,
      site: "vipvisa",
      versions: [
        en({
          id: draft.id,
          updatedAt: draft.updatedAt,
          slug: "n8n-draft",
          content: "<p>One.</p><p>Two.</p>",
        }),
      ],
    });
    expect((await load(groupId)).versions[0]).toMatchObject({
      content: "<p>One.</p><p>Two.</p>",
      contentFormat: "html",
      author: "VIP Group",
      source: "n8n",
    });
  });

  it("says which slug another post of the same site already uses", async () => {
    await n8nPost("visa-guide");
    const clash = await saveBlogPostDraft(pool, {
      site: "vipvisa",
      versions: [fr({ slug: "visa-guide" }), en()],
    });
    expect(clash).toEqual({
      ok: false,
      errors: {
        versions: { en: { slug: "Ce lien est déjà pris par un autre article de ce site." } },
      },
    });
    // The same slugs on another site are free.
    expect((await saveBlogPostDraft(pool, { site: "goexperience", versions: [en()] })).ok).toBe(
      true,
    );
  });

  it("reports a post that no longer exists, and finds nothing for a bad id", async () => {
    const result = await saveBlogPostDraft(pool, {
      groupId: "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11",
      site: "vipvisa",
      versions: [fr()],
    });
    expect(!result.ok && result.errors.form).toMatch(/n’existe plus/);
    expect(await getBlogPostGroup(pool, "not-a-uuid")).toBeNull();
    expect(await getBlogPostGroup(pool, "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11")).toBeNull();
  });
});
