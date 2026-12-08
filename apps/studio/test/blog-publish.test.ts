import { mkdtemp, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BlogVersionDraft } from "../lib/blog/draft";
import { getBlogPostGroup, saveBlogPostDraft } from "../lib/blog/editor";
import {
  deleteBlogPost,
  deleteBlogVersion,
  discardBlogChanges,
  publishBlogVersions,
  publishProblems,
  rowImageIds,
  unpublishBlogVersion,
  type OnlineImages,
  type RemoveImages,
  type VersionRef,
} from "../lib/blog/publish";
import { migrateBlog } from "../lib/blog/schema";
import { localImageStore } from "../lib/blog/image-store";
import { removeUnusedImages, sweepLocalImages } from "../lib/blog/unused-images";

/**
 * Publier / Dépublier / Annuler / Supprimer, on a real server when TEST_DATABASE_URL is set (see
 * postgres-library.test.ts), skipped otherwise.
 */
const url = process.env.TEST_DATABASE_URL;
const SCHEMA = "vgf_blog_publish_test";
let pool: Pool;

const IMG_A = "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11";
const IMG_B = "00000000-0000-4000-8000-000000000002";
const studioImg = (id: string) => `/blog-media/vipvisa/${id}.webp`;
const siteImg = (id: string) => `/api/r2/blog/${id}.webp`;

const fr = (changes: Partial<BlogVersionDraft> = {}): BlogVersionDraft => ({
  locale: "fr",
  title: "Guide du visa",
  description: "Tout savoir.",
  labels: ["Schengen"],
  date: "2026-12-02",
  content: `<p>Bonjour</p><img src="${studioImg(IMG_A)}" alt="Carte">`,
  ...changes,
});
const en = (changes: Partial<BlogVersionDraft> = {}): BlogVersionDraft =>
  fr({ locale: "en", title: "Visa guide", content: "<p>Hello</p>", ...changes });

async function load(groupId: string) {
  const group = await getBlogPostGroup(pool, groupId);
  if (!group) throw new Error("no such post");
  return group;
}
const version = async (groupId: string, locale: "fr" | "en") =>
  (await load(groupId)).versions.find((v) => v.locale === locale)!;
const ref = async (groupId: string, locale: "fr" | "en"): Promise<VersionRef> => {
  const v = await version(groupId, locale);
  return { locale, id: v.id, updatedAt: v.updatedAt };
};

/** A post saved by the studio (drafts). */
async function post(versions = [fr(), en()], coverImage: string | null = null) {
  const result = await saveBlogPostDraft(pool, { site: "vipvisa", versions, coverImage });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.groupId;
}

const removed = () => vi.fn<RemoveImages>(async () => {});

/** A stand-in for « Publier »'s photos: records what goes online, refuses with `problem`. */
const onlineImages = (problem: string | null = null) => ({
  send: vi.fn<OnlineImages["send"]>(async () => problem),
  sent: vi.fn<OnlineImages["sent"]>(async () => {}),
});
let images = onlineImages();

describe("publishProblems / rowImageIds", () => {
  it("asks for a title, a description and some text", () => {
    expect(
      publishProblems({ title: " ", description: "", content: `<p> </p><img src="x">` }),
    ).toEqual({
      title: "Ajoutez un titre avant de publier.",
      description:
        "Ajoutez une description avant de publier : elle s’affiche sur la carte de l’article et dans Google.",
      content: "Ajoutez le texte de l’article avant de publier.",
    });
    expect(publishProblems({ title: "T", description: "D", content: "<p>x</p>" })).toEqual({});
  });

  it("counts no text in a template's titles over sections nobody wrote in", () => {
    const untouched = `<h2>Documents</h2><p data-hint="Un par ligne."></p>`;
    expect(publishProblems({ title: "T", description: "D", content: untouched })).toEqual({
      content: "Ajoutez le texte de l’article avant de publier.",
    });
  });

  it("waits for every photo of the layout blocks", () => {
    const block = (photo: string) =>
      `<div data-block="photos"><figure>${photo}</figure><figure><img src="${siteImg(IMG_A)}" alt=""></figure></div>`;
    expect(
      publishProblems({ title: "T", description: "D", content: `<p>x</p>${block("")}` }),
    ).toEqual({
      content:
        "Une photo manque dans un bloc : ajoutez-la, ou supprimez le bloc, avant de publier.",
    });
    expect(
      publishProblems({
        title: "T",
        description: "D",
        content: `<p>x</p>${block(`<img src="${siteImg(IMG_A)}" alt="">`)}`,
      }),
    ).toEqual({});
  });

  it("finds the images of the content, the cover and the pending changes, once each", () => {
    expect(
      rowImageIds({
        content: `<img src="${siteImg(IMG_A)}"><img src="${siteImg(IMG_A)}">`,
        cover_image: siteImg(IMG_B),
        pending: {
          title: "",
          description: "",
          labels: [],
          content: `<img src="${siteImg(IMG_B)}">`,
          date: "2026-12-02",
          readTime: "",
          coverImage: null,
        },
      }).sort(),
    ).toEqual([IMG_B, IMG_A].sort());
  });
});

describe.skipIf(!url)("publishing (PostgreSQL)", () => {
  beforeAll(() => {
    pool = new Pool({ connectionString: url, options: `-c search_path=${SCHEMA}` });
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    images = onlineImages();
    await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool.query(`CREATE SCHEMA ${SCHEMA}`);
    await migrateBlog(pool);
  });

  it("puts drafts online and fixes their address", async () => {
    const groupId = await post();
    const before = await version(groupId, "fr");
    expect(before.publishedAt).toBeNull();

    expect(
      await publishBlogVersions(
        pool,
        groupId,
        [await ref(groupId, "fr"), await ref(groupId, "en")],
        images,
      ),
    ).toEqual({ ok: true });
    for (const v of (await load(groupId)).versions) {
      expect(v.status).toBe("published");
      expect(v.publishedAt).not.toBeNull();
    }
    // Online: a new title goes to pending, the address does not move.
    const online = await version(groupId, "fr");
    await saveBlogPostDraft(pool, {
      groupId,
      site: "vipvisa",
      versions: [fr({ id: online.id, updatedAt: online.updatedAt, title: "Autre titre" })],
    });
    expect(await version(groupId, "fr")).toMatchObject({
      slug: before.slug,
      title: "Guide du visa",
    });
  });

  it("puts a template's draft online without its hints, the parts left empty, nor empty sections", async () => {
    const hinted = (text: string) => `<p data-hint="${text}"></p>`;
    const groupId = await post([
      fr({
        content: `${hinted("Une introduction.")}<h2>Documents</h2><p data-hint="Les documents.">Passeport</p><ul><li>${hinted("Un par ligne.")}</li></ul><h2>Délais</h2>${hinted("Le délai.")}`,
      }),
    ]);
    // The draft keeps them: the editor shows them again.
    expect((await version(groupId, "fr")).content).toContain("data-hint");

    await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images);
    // « Délais » was left empty: its title goes too.
    expect((await version(groupId, "fr")).content).toBe("<h2>Documents</h2><p>Passeport</p>");
  });

  it("puts pending changes online without hints; a hint alone is no change", async () => {
    const groupId = await post([fr({ content: "<p>Bonjour</p>" })]);
    await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images);
    const online = await version(groupId, "fr");
    const save = async (content: string) => {
      const now = await version(groupId, "fr");
      await saveBlogPostDraft(pool, {
        groupId,
        site: "vipvisa",
        versions: [fr({ id: now.id, updatedAt: now.updatedAt, content })],
      });
      return (await version(groupId, "fr")).pending;
    };

    expect(await save('<p>Bonjour</p><p data-hint="La suite."></p>')).toBeNull();
    expect((await save('<p>Bonjour</p><p data-hint="La suite.">Suite</p>'))?.content).toBe(
      '<p>Bonjour</p><p data-hint="La suite.">Suite</p>',
    );
    await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images);
    expect(await version(groupId, "fr")).toMatchObject({
      content: "<p>Bonjour</p><p>Suite</p>",
      pending: null,
      slug: online.slug,
    });
  });

  it("puts a draft's photos online before it, then lets the studio's copies go", async () => {
    const groupId = await post([fr()], studioImg(IMG_B));
    expect(await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images)).toEqual({
      ok: true,
    });
    expect(images.send).toHaveBeenCalledWith("vipvisa", [IMG_A, IMG_B]);
    expect(images.sent).toHaveBeenCalledWith("vipvisa", [IMG_A, IMG_B]);
    expect(images.send.mock.invocationCallOrder[0]).toBeLessThan(
      images.sent.mock.invocationCallOrder[0]!,
    );
  });

  it("publishes nothing while a photo cannot go online", async () => {
    const problem = "Les photos n’ont pas pu être mises en ligne : R2 ne répond pas.";
    images = onlineImages(problem);
    const groupId = await post([fr()]);
    expect(await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images)).toEqual({
      ok: false,
      errors: { form: problem },
    });
    expect((await version(groupId, "fr")).status).toBe("draft");
    expect(images.sent).not.toHaveBeenCalled();
  });

  it("sends only the photos going online", async () => {
    const withB = `<p>Hello</p><img src="${studioImg(IMG_B)}" alt="">`;
    const groupId = await post([fr(), en({ content: withB })]);
    // The English draft stays aside: its photo too.
    await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images);
    expect(images.send).toHaveBeenCalledWith("vipvisa", [IMG_A]);

    // Online, a new cover saved apart goes with « Publier », the text's photo is gone.
    const now = await version(groupId, "fr");
    await saveBlogPostDraft(pool, {
      groupId,
      site: "vipvisa",
      coverImage: studioImg(IMG_B),
      versions: [fr({ id: now.id, updatedAt: now.updatedAt, content: "<p>Bonjour</p>" })],
    });
    images = onlineImages();
    await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images);
    expect(images.send).toHaveBeenCalledWith("vipvisa", [IMG_B]);

    // Online as it is: nothing to send.
    images = onlineImages();
    await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images);
    expect(images.send).not.toHaveBeenCalled();
  });

  it("refuses a version without a description or text, and publishes nothing", async () => {
    const groupId = await post([fr(), en({ description: "", content: "<p></p>" })]);
    const result = await publishBlogVersions(
      pool,
      groupId,
      [await ref(groupId, "fr"), await ref(groupId, "en")],
      images,
    );
    expect(result).toEqual({
      ok: false,
      errors: {
        versions: {
          en: {
            description:
              "Ajoutez une description avant de publier : elle s’affiche sur la carte de l’article et dans Google.",
            content: "Ajoutez le texte de l’article avant de publier.",
          },
        },
      },
    });
    expect((await load(groupId)).versions.map((v) => v.status)).toEqual(["draft", "draft"]);
  });

  it("puts an online version's pending changes online, by VIP Group", async () => {
    const groupId = await post([fr()]);
    await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images);
    const online = await version(groupId, "fr");
    await saveBlogPostDraft(pool, {
      groupId,
      site: "vipvisa",
      versions: [
        fr({
          id: online.id,
          updatedAt: online.updatedAt,
          title: "Titre revu",
          content: "<p>Revu</p>",
        }),
      ],
      coverImage: studioImg(IMG_B),
    });
    expect((await version(groupId, "fr")).pending).not.toBeNull();

    await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images);
    expect(await version(groupId, "fr")).toMatchObject({
      status: "published",
      slug: online.slug,
      title: "Titre revu",
      content: "<p>Revu</p>",
      contentFormat: "html",
      coverImage: siteImg(IMG_B),
      author: "VIP Group",
      pending: null,
      publishedAt: online.publishedAt,
    });
  });

  it("leaves an online version with nothing pending as it is", async () => {
    const groupId = await post([fr()]);
    await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images);
    const online = await version(groupId, "fr");
    await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images);
    expect((await version(groupId, "fr")).updatedAt).toBe(online.updatedAt);
  });

  it("refuses a version changed since it was loaded, or a post that is gone", async () => {
    const groupId = await post([fr()]);
    const stale = await ref(groupId, "fr");
    const now = await version(groupId, "fr");
    await saveBlogPostDraft(pool, {
      groupId,
      site: "vipvisa",
      versions: [fr({ id: now.id, updatedAt: now.updatedAt, title: "Changé" })],
    });
    const result = await publishBlogVersions(pool, groupId, [stale], images);
    expect(!result.ok && result.errors.form).toMatch(/modifiée entre-temps/);

    const gone = await publishBlogVersions(
      pool,
      "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a99",
      [stale],
      images,
    );
    expect(!gone.ok && gone.errors.form).toMatch(/n’existe plus/);
  });

  it("takes a version off the site, keeping its pending changes as the draft", async () => {
    const groupId = await post([fr()]);
    await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images);
    const online = await version(groupId, "fr");
    await saveBlogPostDraft(pool, {
      groupId,
      site: "vipvisa",
      versions: [fr({ id: online.id, updatedAt: online.updatedAt, title: "En cours" })],
    });

    expect(await unpublishBlogVersion(pool, groupId, await ref(groupId, "fr"))).toEqual({
      ok: true,
    });
    expect(await version(groupId, "fr")).toMatchObject({
      status: "draft",
      title: "En cours",
      pending: null,
      slug: online.slug,
      publishedAt: online.publishedAt,
    });

    const again = await unpublishBlogVersion(pool, groupId, await ref(groupId, "fr"));
    expect(!again.ok && again.errors.form).toBe("La version française n’est pas en ligne.");
  });

  it("drops pending changes and keeps what is online", async () => {
    const groupId = await post([fr()]);
    await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images);
    const online = await version(groupId, "fr");
    await saveBlogPostDraft(pool, {
      groupId,
      site: "vipvisa",
      versions: [fr({ id: online.id, updatedAt: online.updatedAt, title: "Brouillon" })],
    });
    await discardBlogChanges(pool, groupId, await ref(groupId, "fr"));
    expect(await version(groupId, "fr")).toMatchObject({
      title: "Guide du visa",
      pending: null,
      status: "published",
    });
  });

  it("deletes a draft version and only the images no other version uses", async () => {
    const groupId = await post([
      fr({ content: `<p>a</p><img src="${studioImg(IMG_A)}">` }),
      en({ content: `<p>b</p><img src="${studioImg(IMG_A)}"><img src="${studioImg(IMG_B)}">` }),
    ]);
    const remove = removed();
    expect(await deleteBlogVersion(pool, groupId, await ref(groupId, "en"), remove)).toEqual({
      ok: true,
    });
    expect((await load(groupId)).versions.map((v) => v.locale)).toEqual(["fr"]);
    expect(remove).toHaveBeenCalledWith("vipvisa", [IMG_B]); // IMG_A is still in the French one

    // The last version: the post is gone, with its images.
    await deleteBlogVersion(pool, groupId, await ref(groupId, "fr"), remove);
    expect(await getBlogPostGroup(pool, groupId)).toBeNull();
    expect(remove).toHaveBeenLastCalledWith("vipvisa", [IMG_A]);
  });

  it("refuses to delete what is online", async () => {
    const groupId = await post();
    await publishBlogVersions(pool, groupId, [await ref(groupId, "fr")], images);
    const remove = removed();

    const oneVersion = await deleteBlogVersion(pool, groupId, await ref(groupId, "fr"), remove);
    expect(!oneVersion.ok && oneVersion.errors.form).toBe(
      "La version française est en ligne : dépubliez-la d’abord.",
    );
    const wholePost = await deleteBlogPost(pool, groupId, remove);
    expect(!wholePost.ok && wholePost.errors.form).toMatch(/dépubliez d’abord/);
    expect((await load(groupId)).versions).toHaveLength(2);
    expect(remove).not.toHaveBeenCalled();
  });

  it("deletes a post with its cover and images, keeping those another post uses", async () => {
    const groupId = await post(
      [fr({ content: `<p>a</p><img src="${studioImg(IMG_A)}">` }), en()],
      studioImg(IMG_B),
    );
    // Another post shows IMG_A too (pasted by hand in the database).
    const other = await post([fr({ content: `<p>x</p><img src="${studioImg(IMG_A)}">` })]);
    const remove = removed();

    expect(await deleteBlogPost(pool, groupId, remove)).toEqual({ ok: true });
    expect(await getBlogPostGroup(pool, groupId)).toBeNull();
    expect(remove).toHaveBeenCalledWith("vipvisa", [IMG_B]);
    expect(await getBlogPostGroup(pool, other)).not.toBeNull();
  });

  it("keeps a photo's note when the bucket refuses it, and deletes it the next time", async () => {
    const groupId = await post([fr({ content: "<p>Bonjour</p>" })]);
    await pool.query(
      "INSERT INTO blog_unused_images (group_id, image_id, site) VALUES ($1, $2, 'vipvisa')",
      [groupId, IMG_B],
    );
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = vi.fn<RemoveImages>(async () => {
      throw new Error("R2 down");
    });
    expect(await removeUnusedImages(pool, groupId, failing)).toEqual([]);
    expect(error).toHaveBeenCalled();
    error.mockRestore();

    const remove = removed();
    expect(await removeUnusedImages(pool, groupId, remove)).toEqual([
      { site: "vipvisa", id: IMG_B },
    ]);
    expect(remove).toHaveBeenCalledWith("vipvisa", [IMG_B]);
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM blog_unused_images");
    expect(rows[0].n).toBe(0);
  });

  it("still deletes the post when the bucket refuses to delete an image", async () => {
    const groupId = await post([fr()]);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = vi.fn<RemoveImages>(async () => {
      throw new Error("R2 down");
    });
    expect(await deleteBlogPost(pool, groupId, failing)).toEqual({ ok: true });
    expect(await getBlogPostGroup(pool, groupId)).toBeNull();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("deletes from the studio's disk the photos no post uses after a week, and only those", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "blog-images-"));
    try {
      const store = localImageStore(dir);
      const IMG_C = "00000000-0000-4000-8000-000000000003";
      for (const id of [IMG_A, IMG_B, IMG_C]) await store.save("vipvisa", id, new Uint8Array([1]));
      const now = new Date("2026-12-20T12:00:00Z");
      const weekAgo = new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000);
      // A used by a post, B left unsaved a week ago, C sent today.
      await utimes(path.join(dir, "vipvisa", `${IMG_A}.webp`), weekAgo, weekAgo);
      await utimes(path.join(dir, "vipvisa", `${IMG_B}.webp`), weekAgo, weekAgo);
      const today = new Date(now.getTime() - 60 * 60 * 1000);
      await utimes(path.join(dir, "vipvisa", `${IMG_C}.webp`), today, today);
      await post([fr()]);

      expect(await sweepLocalImages(pool, store, now)).toEqual([{ site: "vipvisa", id: IMG_B }]);
      expect((await store.list()).map((image) => image.id).sort()).toEqual([IMG_C, IMG_A].sort());
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
