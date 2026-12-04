import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteBlogPostAction,
  discardBlogChangesAction,
  publishBlogPostAction,
  saveBlogDraftAction,
  unpublishBlogVersionAction,
} from "../app/blogs/actions";
import { migrateBlog } from "../lib/blog/schema";

/**
 * The editor's server actions end to end (check, save, publish, answer with the post as it now
 * is), on a real server when TEST_DATABASE_URL is set (see postgres-library.test.ts).
 */
const url = process.env.TEST_DATABASE_URL;
const SCHEMA = "vgf_blog_actions_test";
const pool = vi.hoisted(() => ({ current: null as Pool | null }));
const removed = vi.hoisted(() => [] as string[][]);

vi.mock("../lib/blog/db", () => ({ getBlogPool: () => pool.current }));
vi.mock("../lib/blog/image-upload", () => ({
  removeBlogImages: async (_site: string, ids: string[]) => {
    removed.push(ids);
  },
}));

const IMG = "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11";
const draft = (fr: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  site: "vipvisa",
  coverImage: null,
  versions: [
    {
      locale: "fr",
      title: "Guide du visa",
      description: "Tout savoir.",
      labels: [],
      date: "2026-12-03",
      content: `<p>Bonjour</p><img src="/blog-media/vipvisa/${IMG}.webp" alt="Carte">`,
      ...fr,
    },
  ],
  ...extra,
});

describe.skipIf(!url)("blog actions (PostgreSQL)", () => {
  beforeAll(() => {
    pool.current = new Pool({ connectionString: url, options: `-c search_path=${SCHEMA}` });
  });

  afterAll(async () => {
    await pool.current?.end();
  });

  beforeEach(async () => {
    removed.length = 0;
    await pool.current!.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool.current!.query(`CREATE SCHEMA ${SCHEMA}`);
    await migrateBlog(pool.current!);
  });

  it("saves and publishes a new post in one go, and answers with it online", async () => {
    const result = await publishBlogPostAction({ draft: draft(), locales: ["fr"] });
    expect(result.ok).toBe(true);
    const post = result.post!;
    expect(post.groupId).toBeTruthy();
    expect(post.versions.fr).toMatchObject({ published: true, hasPending: false });
    // The editor reads images through the studio.
    expect(post.versions.fr!.content).toContain(`/blog-media/vipvisa/${IMG}.webp`);
    const { rows } = await pool.current!.query(
      "SELECT status, slug, published_at, content FROM blog_posts",
    );
    expect(rows[0]).toMatchObject({ status: "published", slug: "guide-du-visa" });
    expect(rows[0].published_at).toBeInstanceOf(Date);
    expect(rows[0].content).toContain(`/api/r2/blog/${IMG}.webp`);
  });

  it("saves nothing when a chosen version cannot go online", async () => {
    const result = await publishBlogPostAction({
      draft: draft({ description: " " }),
      locales: ["fr"],
    });
    expect(result).toEqual({
      ok: false,
      errors: {
        versions: {
          fr: {
            description:
              "Ajoutez une description avant de publier : elle s’affiche sur la carte de l’article et dans Google.",
          },
        },
      },
    });
    const { rows } = await pool.current!.query("SELECT count(*)::int AS n FROM blog_posts");
    expect(rows[0].n).toBe(0);
  });

  it("keeps an online version's changes apart until published again, or drops them", async () => {
    const first = await publishBlogPostAction({ draft: draft(), locales: ["fr"] });
    const fr = first.post!.versions.fr!;
    const groupId = first.post!.groupId!;

    const saved = await saveBlogDraftAction(
      draft(
        { id: fr.id, updatedAt: fr.updatedAt, title: "Guide du visa 2027", content: fr.content },
        { groupId },
      ),
    );
    expect(saved.ok && saved.versions[0]!.pending).toBe(true);
    const live = await pool.current!.query("SELECT title, slug FROM blog_posts");
    expect(live.rows[0]).toEqual({ title: "Guide du visa", slug: "guide-du-visa" });

    const ref = saved.ok ? saved.versions[0]! : null;
    const dropped = await discardBlogChangesAction({ groupId, version: ref });
    expect(dropped.ok && dropped.post!.versions.fr).toMatchObject({
      title: "Guide du visa",
      hasPending: false,
    });

    // Changed again and published without a save first: the editor sends its draft.
    const again = dropped.ok ? dropped.post!.versions.fr! : fr;
    const republished = await publishBlogPostAction({
      draft: draft(
        { id: again.id, updatedAt: again.updatedAt, title: "Guide 2027", content: again.content },
        { groupId },
      ),
      locales: ["fr"],
    });
    expect(republished.ok && republished.post!.versions.fr).toMatchObject({
      title: "Guide 2027",
      published: true,
      hasPending: false,
    });
    // An online version keeps its address.
    const after = await pool.current!.query("SELECT title, slug FROM blog_posts");
    expect(after.rows[0]).toEqual({ title: "Guide 2027", slug: "guide-du-visa" });
  });

  it("deletes a post only once it is off the site, with its images", async () => {
    const first = await publishBlogPostAction({ draft: draft(), locales: ["fr"] });
    const groupId = first.post!.groupId!;
    const refused = await deleteBlogPostAction({ groupId });
    expect(refused.ok).toBe(false);

    const fr = first.post!.versions.fr!;
    const off = await unpublishBlogVersionAction({
      groupId,
      version: { locale: "fr", id: fr.id, updatedAt: fr.updatedAt },
    });
    expect(off.ok && off.post!.versions.fr!.published).toBe(false);

    expect(await deleteBlogPostAction({ groupId })).toEqual({ ok: true, post: null });
    expect(removed).toEqual([[IMG]]);
  });

  it("refuses what it cannot read", async () => {
    const unreadable = { ok: false, errors: { form: "Demande illisible : rechargez la page." } };
    expect(await publishBlogPostAction({ draft: draft(), locales: [] })).toEqual(unreadable);
    expect(await publishBlogPostAction({ groupId: "g", locales: ["fr"] })).toEqual(unreadable);
    expect(await unpublishBlogVersionAction({ groupId: "g", version: { locale: "de" } })).toEqual(
      unreadable,
    );
  });
});
