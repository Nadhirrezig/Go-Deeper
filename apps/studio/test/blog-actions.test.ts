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
/** « Publier »'s photos: what went to the bucket, what left the studio, a refusal to give. */
const online = vi.hoisted(() => ({
  sent: [] as string[][],
  settled: [] as string[][],
  problem: null as string | null,
}));
/** The studio's disk: the photos it holds and when each was kept. */
const disk = vi.hoisted(() => new Map<string, Date>());

vi.mock("../lib/blog/db", () => ({ getBlogPool: () => pool.current }));
vi.mock("../lib/blog/image-upload", () => ({
  removeBlogImages: async (_site: string, ids: string[]) => {
    removed.push(ids);
  },
  onlineImages: () => ({
    send: async (_site: string, ids: string[]) => {
      online.sent.push(ids);
      return online.problem;
    },
    sent: async (_site: string, ids: string[]) => {
      online.settled.push(ids);
    },
  }),
}));
vi.mock("../lib/blog/image-store", () => ({
  localImageStore: () => ({
    list: async () => [...disk].map(([id, savedAt]) => ({ site: "vipvisa", id, savedAt })),
    remove: async (_site: string, id: string) => {
      disk.delete(id);
    },
  }),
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
    online.sent.length = 0;
    online.settled.length = 0;
    online.problem = null;
    disk.clear();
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

  it("puts the post's photos online with it, and lets the studio's copies go", async () => {
    const result = await publishBlogPostAction({ draft: draft(), locales: ["fr"] });
    expect(result.ok).toBe(true);
    expect(online.sent).toEqual([[IMG]]);
    expect(online.settled).toEqual([[IMG]]);
  });

  it("keeps the post a draft when its photos cannot go online", async () => {
    online.problem = "Les photos ne peuvent pas être mises en ligne : il manque les clés R2.";
    const result = await publishBlogPostAction({ draft: draft(), locales: ["fr"] });
    expect(result).toMatchObject({ ok: false, errors: { form: online.problem } });
    // Saved, not online; its photo stays on the studio.
    expect(result.post?.versions.fr).toMatchObject({ published: false });
    expect(online.settled).toEqual([]);
  });

  it("deletes after Publier the studio's photos left unsaved for a week", async () => {
    const LEFT = "00000000-0000-4000-8000-000000000009";
    const RECENT = "00000000-0000-4000-8000-00000000000a";
    disk.set(LEFT, new Date(Date.now() - 8 * 24 * 60 * 60 * 1000));
    disk.set(RECENT, new Date());
    disk.set(IMG, new Date(Date.now() - 8 * 24 * 60 * 60 * 1000)); // the post's own
    await saveBlogDraftAction(draft());
    expect([...disk.keys()].sort()).toEqual([IMG, LEFT, RECENT].sort()); // a save sweeps nothing

    expect((await publishBlogPostAction({ draft: draft(), locales: ["fr"] })).ok).toBe(true);
    expect([...disk.keys()].sort()).toEqual([IMG, RECENT].sort());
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

  describe("photos the post stopped using", () => {
    const A = "00000000-0000-4000-8000-00000000000a";
    const B = "00000000-0000-4000-8000-00000000000b";
    const studio = (id: string) => `/blog-media/vipvisa/${id}.webp`;
    const text = { content: "<p>Bonjour</p>" };
    const notes = async () =>
      (
        await pool.current!.query<{ image_id: string }>(
          "SELECT image_id::text FROM blog_unused_images ORDER BY image_id",
        )
      ).rows.map((row) => row.image_id);
    /** The version as the editor knows it now. */
    const loaded = async (groupId: string) => {
      const { rows } = await pool.current!.query(
        "SELECT id, updated_at FROM blog_posts WHERE group_id = $1 AND locale = 'fr'",
        [groupId],
      );
      return { id: rows[0].id, updatedAt: rows[0].updated_at.toISOString() };
    };

    it("deletes an online cover once its replacement is published, not at the save", async () => {
      const first = await publishBlogPostAction({
        draft: draft(text, { coverImage: studio(A), uploads: [studio(A)] }),
        locales: ["fr"],
      });
      const groupId = first.post!.groupId!;
      expect(removed).toEqual([]);

      // The new cover is saved: the online one is still on the site.
      const saved = await saveBlogDraftAction(
        draft(
          { ...(await loaded(groupId)), ...text, title: "Guide 2027" },
          { groupId, coverImage: studio(B), uploads: [studio(B)] },
        ),
      );
      expect(saved.ok).toBe(true);
      expect(removed).toEqual([]);
      expect(await notes()).toEqual([]);

      const published = await publishBlogPostAction({
        groupId,
        versions: [{ locale: "fr", ...(await loaded(groupId)) }],
        locales: ["fr"],
        uploads: [],
      });
      expect(published.ok).toBe(true);
      expect(removed).toEqual([[A]]);
      expect(await notes()).toEqual([]);
    });

    it("deletes a photo replaced before the first save, and one dropped from a draft, at Publier", async () => {
      // A cover uploaded, then replaced before saving.
      const saved = await saveBlogDraftAction(
        draft(
          { content: `<p>Bonjour</p><img src="${studio(A)}" alt="">` },
          { coverImage: studio(B), uploads: [studio(A), studio(B), studio(IMG)] },
        ),
      );
      if (!saved.ok) throw new Error("not saved");
      expect(await notes()).toEqual([IMG]);
      // The photo in the text is removed, saved again: noted, still in the bucket.
      await saveBlogDraftAction(
        draft(
          { ...(await loaded(saved.groupId)), ...text },
          { groupId: saved.groupId, coverImage: studio(B) },
        ),
      );
      expect(await notes()).toEqual([A, IMG]);
      expect(removed).toEqual([]);

      await publishBlogPostAction({
        groupId: saved.groupId,
        versions: [{ locale: "fr", ...(await loaded(saved.groupId)) }],
        locales: ["fr"],
      });
      expect(removed.flat().sort()).toEqual([A, IMG]);
      expect(await notes()).toEqual([]);
    });

    it("Annuler les modifications deletes the photos only the changes held", async () => {
      const first = await publishBlogPostAction({
        draft: draft(text, { coverImage: studio(A) }),
        locales: ["fr"],
      });
      const groupId = first.post!.groupId!;
      await saveBlogDraftAction(
        draft(
          { ...(await loaded(groupId)), ...text, title: "Autre" },
          { groupId, coverImage: studio(B) },
        ),
      );
      const dropped = await discardBlogChangesAction({
        groupId,
        version: { locale: "fr", ...(await loaded(groupId)) },
      });
      expect(dropped.ok).toBe(true);
      expect(removed).toEqual([[B]]);
    });

    it("keeps a photo another post uses, and forgets its note", async () => {
      const other = await saveBlogDraftAction(
        draft({ content: `<p>x</p><img src="${studio(A)}">` }),
      );
      expect(other.ok).toBe(true);
      const first = await publishBlogPostAction({
        draft: draft({ title: "Deux", content: `<p>y</p><img src="${studio(A)}">` }),
        locales: ["fr"],
      });
      const groupId = first.post!.groupId!;
      await saveBlogDraftAction(
        draft({ ...(await loaded(groupId)), title: "Deux", ...text }, { groupId }),
      );
      await publishBlogPostAction({
        groupId,
        versions: [{ locale: "fr", ...(await loaded(groupId)) }],
        locales: ["fr"],
      });
      expect(removed).toEqual([]);
      expect(await notes()).toEqual([]);
    });

    it("deletes the uploads a confirmed action reports and the post does not keep", async () => {
      const first = await publishBlogPostAction({ draft: draft(text), locales: ["fr"] });
      const groupId = first.post!.groupId!;
      const off = await unpublishBlogVersionAction({
        groupId,
        version: { locale: "fr", ...(await loaded(groupId)) },
        uploads: [studio(A)],
      });
      expect(off.ok).toBe(true);
      expect(removed).toEqual([[A]]);
    });
  });

  it("refuses what it cannot read", async () => {
    const unreadable = { ok: false, errors: { form: "Demande illisible : rechargez la page." } };
    expect(await publishBlogPostAction({ draft: draft(), locales: [] })).toEqual(unreadable);
    expect(await publishBlogPostAction({ groupId: "g", locales: ["fr"] })).toEqual(unreadable);
    expect(await unpublishBlogVersionAction({ groupId: "g", version: { locale: "de" } })).toEqual(
      unreadable,
    );
    expect(await deleteBlogPostAction({ groupId: "g", uploads: "/blog-media/x" })).toEqual(
      unreadable,
    );
  });
});
