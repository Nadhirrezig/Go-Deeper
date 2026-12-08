import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BlogVersionDraft } from "../lib/blog/draft";
import { getBlogPostGroup, saveBlogPostDraft } from "../lib/blog/editor";
import { migrateBlog } from "../lib/blog/schema";
import { findBlogTemplate } from "../lib/blog/templates";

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
  description: "Tout savoir.",
  labels: ["Schengen"],
  date: "2026-12-02",
  content: "<p>Bonjour <script>x</script><strong>monde</strong></p>",
  ...changes,
});
const en = (changes: Partial<BlogVersionDraft> = {}): BlogVersionDraft =>
  fr({ locale: "en", title: "Visa guide", ...changes });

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

  it("saves a post started from a template without its hints nor its parts left empty", async () => {
    const guide = findBlogTemplate("guide-visa")!;
    const content = guide.versions.fr.content.replace(
      'data-hint="Les voyageurs concernés, ceux qui en sont dispensés, les cas particuliers."></p>',
      'data-hint="Les voyageurs concernés, ceux qui en sont dispensés, les cas particuliers.">Les Tunisiens.</p>',
    );
    const result = await saveBlogPostDraft(
      pool,
      { site: guide.site, versions: [fr({ content })] },
      ids,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [saved] = (await load(result.groupId)).versions;
    expect(saved!.content).not.toContain("data-hint");
    expect(saved!.content).toMatch(
      /^<h2>Qui doit faire la demande \?<\/h2><p>Les Tunisiens\.<\/p><h2>Les documents à fournir<\/h2><h2>/,
    );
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
      versions: [{ locale: "fr", id: loaded.id, updatedAt: saved.updatedAt, pending: false }],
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
      { groupId, site: "goexperience", versions: [fr()] },
      ids,
    );
    expect(result).toMatchObject({ ok: true, groupId });
    const group = await load(groupId);
    expect(group.versions.map((v) => [v.locale, v.site, v.status, v.source])).toEqual([
      ["fr", "vipvisa", "draft", "studio"],
      ["en", "vipvisa", "published", "n8n"],
    ]);
  });

  it("keeps an online version as it is and saves its changes as pending", async () => {
    const groupId = await n8nPost("online");
    const online = (await load(groupId)).versions[0]!;
    const result = await saveBlogPostDraft(pool, {
      groupId,
      site: "vipvisa",
      versions: [
        en({
          id: online.id,
          updatedAt: online.updatedAt,
          title: "New title",
          content: "<p>New</p>",
        }),
      ],
      coverImage: "/blog-media/vipvisa/6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11.webp",
    });
    expect(result.ok).toBe(true);
    const saved = (await load(groupId)).versions[0]!;
    // What the site shows does not move…
    expect(saved).toMatchObject({
      status: "published",
      slug: "online",
      title: "From n8n",
      content: "One.\n\nTwo.",
      coverImage: null,
      author: "VIP VISA Editorial",
    });
    // …the changes wait for "Publier".
    expect(saved.pending).toEqual({
      title: "New title",
      description: "Tout savoir.",
      labels: ["Schengen"],
      content: "<p>New</p>",
      date: "2026-12-02",
      readTime: "1 min read",
      coverImage: "/api/r2/blog/6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11.webp",
    });
  });

  it("keeps nothing pending when the changes are what is online", async () => {
    const groupId = await n8nPost("same");
    const online = (await load(groupId)).versions[0]!;
    await saveBlogPostDraft(pool, {
      groupId,
      site: "vipvisa",
      versions: [
        en({
          id: online.id,
          updatedAt: online.updatedAt,
          title: "From n8n",
          description: "d",
          labels: ["Tips"],
          // n8n's text as the editor shows it.
          content: "<p>One.</p><p>Two.</p>",
          date: "2026-12-01",
        }),
      ],
    });
    expect((await load(groupId)).versions[0]!.pending).toBeNull();
  });

  it("keeps the address of a version once published, even back as a draft", async () => {
    const groupId = await n8nPost("first-address");
    await pool.query("UPDATE blog_posts SET status = 'draft' WHERE group_id = $1", [groupId]);
    const draft = (await load(groupId)).versions[0]!;
    await saveBlogPostDraft(pool, {
      groupId,
      site: "vipvisa",
      versions: [en({ id: draft.id, updatedAt: draft.updatedAt, title: "A whole new title" })],
    });
    expect((await load(groupId)).versions[0]).toMatchObject({
      title: "A whole new title",
      slug: "first-address",
      pending: null,
    });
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

  it("makes each slug from the title, numbered when the site already uses it", async () => {
    await n8nPost("visa-guide"); // vipvisa, English
    const result = await saveBlogPostDraft(pool, { site: "vipvisa", versions: [fr(), en()] });
    if (!result.ok) throw new Error("not saved");
    const slugs = (await load(result.groupId)).versions.map((v) => [v.locale, v.slug]);
    expect(slugs).toEqual([
      ["fr", "guide-du-visa"],
      ["en", "visa-guide-2"],
    ]);
    // Free on another site; a third one here gets -3.
    const other = await saveBlogPostDraft(pool, { site: "goexperience", versions: [en()] });
    const third = await saveBlogPostDraft(pool, { site: "vipvisa", versions: [en()] });
    if (!other.ok || !third.ok) throw new Error("not saved");
    expect((await load(other.groupId)).versions[0]!.slug).toBe("visa-guide");
    expect((await load(third.groupId)).versions[0]!.slug).toBe("visa-guide-3");
  });

  it("lets a draft's slug follow its title, and keeps its own slug on a new save", async () => {
    const created = await saveBlogPostDraft(pool, { site: "vipvisa", versions: [fr()] });
    if (!created.ok) throw new Error("not saved");
    const saveTitle = async (title: string) => {
      const current = (await load(created.groupId)).versions[0]!;
      await saveBlogPostDraft(pool, {
        groupId: created.groupId,
        site: "vipvisa",
        versions: [fr({ id: current.id, updatedAt: current.updatedAt, title })],
      });
      return (await load(created.groupId)).versions[0]!.slug;
    };
    expect(await saveTitle("Guide du visa")).toBe("guide-du-visa"); // not -2: it is its own
    expect(await saveTitle("Visa Schengen : été 2027")).toBe("visa-schengen-ete-2027");
  });

  it("numbers after a title's own number, and makes a slug of any title", async () => {
    await saveBlogPostDraft(pool, { site: "vipvisa", versions: [fr({ title: "Visa 2027" })] });
    const again = await saveBlogPostDraft(pool, {
      site: "vipvisa",
      versions: [fr({ title: "Visa 2027" })],
    });
    const symbols = await saveBlogPostDraft(pool, {
      site: "vipvisa",
      versions: [fr({ title: "!!!" })],
    });
    const long = await saveBlogPostDraft(pool, {
      site: "vipvisa",
      versions: [fr({ title: "Très long titre ".repeat(20) })],
    });
    if (!again.ok || !symbols.ok || !long.ok) throw new Error("not saved");
    expect((await load(again.groupId)).versions[0]!.slug).toBe("visa-2027-2");
    expect((await load(symbols.groupId)).versions[0]!.slug).toBe("article");
    const longSlug = (await load(long.groupId)).versions[0]!.slug;
    expect(longSlug.length).toBeLessThanOrEqual(110);
    expect(longSlug).toMatch(/^tres-long-titre-.*[a-z0-9]$/);
  });

  it("gives two posts saved at the same moment different slugs", async () => {
    const results = await Promise.all(
      [1, 2, 3].map(() => saveBlogPostDraft(pool, { site: "vipvisa", versions: [en()] })),
    );
    const slugs = await Promise.all(
      results.map(async (result) => {
        if (!result.ok) throw new Error("not saved");
        return (await load(result.groupId)).versions[0]!.slug;
      }),
    );
    expect(slugs.sort()).toEqual(["visa-guide", "visa-guide-2", "visa-guide-3"]);
  });

  it("saves the cover and the images under the site's address, dropping any other", async () => {
    const img = "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11";
    const content =
      `<p>Voir :</p><img src="/blog-media/vipvisa/${img}.webp" alt="Carte">` +
      `<img src="/blog-media/goexperience/${img}.webp"><img src="https://evil.example/x.png">`;
    const created = await saveBlogPostDraft(pool, {
      site: "vipvisa",
      versions: [fr({ content }), en({ content })],
      coverImage: `/blog-media/vipvisa/${img}.webp`,
    });
    if (!created.ok) throw new Error("not saved");
    const group = await load(created.groupId);
    for (const version of group.versions) {
      expect(version.coverImage).toBe(`/api/r2/blog/${img}.webp`);
      expect(version.content).toBe(
        `<p>Voir :</p><img src="/api/r2/blog/${img}.webp" alt="Carte" />`,
      );
    }

    // Left out: each version keeps its cover. null: removed.
    const keep = group.versions.map((v) =>
      fr({ locale: v.locale, id: v.id, updatedAt: v.updatedAt }),
    );
    await saveBlogPostDraft(pool, { groupId: created.groupId, site: "vipvisa", versions: keep });
    expect((await load(created.groupId)).versions[0]!.coverImage).toBe(`/api/r2/blog/${img}.webp`);
    const again = (await load(created.groupId)).versions.map((v) =>
      fr({ locale: v.locale, id: v.id, updatedAt: v.updatedAt }),
    );
    await saveBlogPostDraft(pool, {
      groupId: created.groupId,
      site: "vipvisa",
      versions: again,
      coverImage: null,
    });
    expect((await load(created.groupId)).versions.map((v) => v.coverImage)).toEqual([null, null]);
  });

  it("refuses another site's image as a cover", async () => {
    const created = await saveBlogPostDraft(pool, {
      site: "vipvisa",
      versions: [fr()],
      coverImage: "/blog-media/goexperience/6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11.webp",
    });
    if (!created.ok) throw new Error("not saved");
    expect((await load(created.groupId)).versions[0]!.coverImage).toBeNull();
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
