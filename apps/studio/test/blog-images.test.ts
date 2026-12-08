import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BlogImageError,
  blogImageBucket,
  convertBlogImage,
  onlineImages,
  readBlogImage,
  removeBlogImages,
  uploadBlogImage,
} from "../lib/blog/image-upload";
import { localImageStore, type LocalImageStore } from "../lib/blog/image-store";
import {
  checkImageFile,
  coverToSite,
  coverToStudio,
  hasStudioImage,
  keepPastedImages,
  toSiteImages,
  toStudioImages,
} from "../lib/blog/images";
import { createR2Client, type R2Client } from "../lib/r2/client";
import { createFakeR2, type FakeR2 } from "./r2-fake";

const ID = "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11";
const OTHER = "00000000-0000-4000-8000-000000000001";

describe("image addresses: database ↔ studio", () => {
  it("shows a saved post's images through the studio, and saves them back", () => {
    const saved = `<p>x</p><img src="/api/r2/blog/${ID}.webp" alt="a"><img src="/api/r2/blog/${OTHER}.webp">`;
    const studio = toStudioImages(saved, "vipvisa");
    expect(studio).toBe(
      `<p>x</p><img src="/blog-media/vipvisa/${ID}.webp" alt="a"><img src="/blog-media/vipvisa/${OTHER}.webp">`,
    );
    expect(toSiteImages(studio, "vipvisa")).toBe(saved);
    expect(hasStudioImage(studio)).toBe(true);
    expect(hasStudioImage(saved)).toBe(false);
  });

  it("does not turn another site's studio image into this site's", () => {
    const studio = `<img src="/blog-media/goexperience/${ID}.webp">`;
    expect(toSiteImages(studio, "vipvisa")).toBe(studio); // left as is: cleaning drops it
  });

  it("converts a cover both ways, and drops anything else", () => {
    expect(coverToStudio(`/api/r2/blog/${ID}.webp`, "goexperience")).toBe(
      `/blog-media/goexperience/${ID}.webp`,
    );
    expect(coverToSite(`/blog-media/goexperience/${ID}.webp`, "goexperience")).toBe(
      `/api/r2/blog/${ID}.webp`,
    );
    expect(coverToSite(`/blog-media/vipvisa/${ID}.webp`, "goexperience")).toBeNull();
    expect(coverToSite("https://evil.example/x.webp", "vipvisa")).toBeNull();
    expect(coverToSite(null, "vipvisa")).toBeNull();
    expect(coverToStudio(null, "vipvisa")).toBeNull();
    expect(coverToStudio("/api/r2/blog/x.webp", "vipvisa")).toBeNull();
  });
});

describe("keepPastedImages", () => {
  it("keeps only this site's images already in the studio", () => {
    const own = `<img src="/blog-media/vipvisa/${ID}.webp" alt="a">`;
    const html =
      `<p>x</p>${own}<img src="/blog-media/goexperience/${ID}.webp">` +
      `<img src="https://www.example.com/x.jpg"><img src="/blog-media/vipvisa/../x.webp">`;
    expect(keepPastedImages(html, "vipvisa")).toBe(`<p>x</p>${own}`);
    expect(keepPastedImages(html, undefined)).toBe("<p>x</p>");
  });
});

describe("checkImageFile", () => {
  it("accepts the usual formats up to 10 MB", () => {
    expect(checkImageFile({ type: "image/jpeg", size: 10 * 1024 * 1024 })).toBeNull();
    expect(checkImageFile({ type: "image/png", size: 1 })).toBeNull();
  });

  it("explains a refusal in French", () => {
    expect(checkImageFile({ type: "image/jpeg", size: 10 * 1024 * 1024 + 1 })).toBe(
      "Image trop lourde : 10 Mo au plus.",
    );
    expect(checkImageFile({ type: "image/heic", size: 1 })).toMatch(/^Format non pris en charge/);
    expect(checkImageFile({ type: "application/pdf", size: 1 })).toMatch(/^Format non pris/);
  });
});

const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#2a6" } })
    .png()
    .toBuffer();

const file = (bytes: Uint8Array, type = "image/png") => ({
  size: bytes.byteLength,
  type,
  arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer,
});

describe("convertBlogImage", () => {
  it("makes a WebP at most 1600 px wide, keeping the proportions", async () => {
    const big = await convertBlogImage(await png(4000, 3000));
    expect([big.width, big.height]).toEqual([1600, 1200]);
    expect((await sharp(big.body).metadata()).format).toBe("webp");

    const small = await convertBlogImage(await png(300, 200));
    expect([small.width, small.height]).toEqual([300, 200]); // never enlarged
  });

  it("turns phone photos upright", async () => {
    // A 300×100 photo whose EXIF says "rotate 90°" (orientation 6).
    const sideways = await sharp({
      create: { width: 300, height: 100, channels: 3, background: "#000" },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const upright = await convertBlogImage(sideways);
    expect([upright.width, upright.height]).toEqual([100, 300]);
  });

  it("refuses a file that is not an image", async () => {
    await expect(convertBlogImage(new TextEncoder().encode("not an image"))).rejects.toThrow(
      BlogImageError,
    );
  });
});

describe("the studio's disk (localImageStore)", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "blog-images-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("keeps, lists, reads and deletes a site's photos", async () => {
    const store = localImageStore(dir);
    await store.save("vipvisa", ID, new Uint8Array([1, 2, 3]));
    await store.save("goexperience", OTHER, new Uint8Array([4]));
    expect(await readFile(path.join(dir, "vipvisa", `${ID}.webp`))).toEqual(Buffer.from([1, 2, 3]));
    expect(await store.read("vipvisa", ID)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await store.read("goexperience", ID)).toBeNull();
    expect((await store.list()).map(({ site, id }) => `${site}/${id}`).sort()).toEqual(
      [`goexperience/${OTHER}`, `vipvisa/${ID}`].sort(),
    );
    await store.remove("vipvisa", ID);
    await store.remove("vipvisa", ID); // already gone
    expect(await store.read("vipvisa", ID)).toBeNull();
  });

  it("refuses anything but a photo's id", async () => {
    const store = localImageStore(dir);
    await expect(store.save("vipvisa", "../secret", new Uint8Array([1]))).rejects.toThrow();
    expect(await store.read("vipvisa", "../secret")).toBeNull();
    expect(await localImageStore(path.join(dir, "none")).list()).toEqual([]);
  });
});

describe("blog photos: studio first, the site's bucket at « Publier »", () => {
  const config = {
    endpoint: "https://acc.r2.cloudflarestorage.com",
    bucket: "vipvisa",
    credentials: { accessKeyId: "AKID", secretAccessKey: "SECRET" },
  };
  let dir: string;
  let store: LocalImageStore;
  let r2: FakeR2;
  let client: R2Client;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "blog-images-"));
    store = localImageStore(dir);
    r2 = createFakeR2({ bucket: "vipvisa" });
    client = createR2Client(config, { fetch: r2.fetch, sleep: async () => {} });
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });
  const withoutR2Keys = () => {
    for (const name of [
      "R2_ACCOUNT_ID",
      "R2_ACCESS_KEY_ID",
      "R2_SECRET_ACCESS_KEY",
      "R2_ENDPOINT",
    ]) {
      vi.stubEnv(name, "");
    }
  };

  it("keeps an upload on the studio, without R2 keys, and gives its studio address", async () => {
    withoutR2Keys();
    const image = await uploadBlogImage("vipvisa", file(await png(2000, 1000)), {
      store,
      newId: () => ID,
    });
    expect(image).toEqual({ src: `/blog-media/vipvisa/${ID}.webp`, width: 1600, height: 800 });
    const kept = await store.read("vipvisa", ID);
    expect((await sharp(kept!).metadata()).format).toBe("webp");
  });

  it("refuses a heavy or unknown file before converting it", async () => {
    const heavy = {
      size: 11 * 1024 * 1024,
      type: "image/jpeg",
      arrayBuffer: async () => new ArrayBuffer(0),
    };
    await expect(uploadBlogImage("vipvisa", heavy, { store })).rejects.toThrow("Image trop lourde");
    await expect(
      uploadBlogImage("vipvisa", file(new Uint8Array([1]), "image/heic"), { store }),
    ).rejects.toThrow(/Format non pris en charge/);
    expect(await store.list()).toEqual([]);
  });

  it("says when the studio's disk refuses the photo", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const full: LocalImageStore = {
      ...store,
      save: async () => {
        throw new Error("ENOSPC");
      },
    };
    await expect(
      uploadBlogImage("vipvisa", file(await png(10, 10)), { store: full }),
    ).rejects.toThrow(/disque du studio/);
    error.mockRestore();
  });

  it("shows the studio's copy first, else the site's", async () => {
    await store.save("vipvisa", ID, new Uint8Array([1]));
    r2.objects.set(`blog/${OTHER}.webp`, { body: new Uint8Array([2]), contentType: "image/webp" });
    expect(await readBlogImage("vipvisa", ID, { store, client })).toEqual(new Uint8Array([1]));
    expect(r2.log).toEqual([]);
    expect(await readBlogImage("vipvisa", OTHER, { store, client })).toEqual(new Uint8Array([2]));
    expect(await readBlogImage("vipvisa", "../secret", { store, client })).toBeNull();
    withoutR2Keys();
    expect(await readBlogImage("vipvisa", OTHER, { store })).toBeNull();
  });

  it("puts the studio's photos in the bucket, checks the others are there, then drops its copies", async () => {
    await store.save("vipvisa", ID, new Uint8Array([1]));
    r2.objects.set(`blog/${OTHER}.webp`, { body: new Uint8Array([2]), contentType: "image/webp" });
    const images = onlineImages({ store, client: () => client });

    expect(await images.send("vipvisa", [ID, OTHER])).toBeNull();
    expect(r2.log).toEqual([`PUT blog/${ID}.webp`, `LIST blog/${OTHER}.webp`]);
    expect(r2.objects.get(`blog/${ID}.webp`)).toEqual({
      body: new Uint8Array([1]),
      contentType: "image/webp",
    });
    expect(await store.read("vipvisa", ID)).not.toBeNull(); // until the versions are online

    await images.sent("vipvisa", [ID, OTHER]);
    expect(await store.list()).toEqual([]);
    // Shown from the bucket from then on.
    expect(await readBlogImage("vipvisa", ID, { store, client })).toEqual(new Uint8Array([1]));
  });

  it("explains why the photos cannot go online", async () => {
    const images = onlineImages({ store, client: () => client });
    expect(await images.send("vipvisa", [ID])).toMatch(/^Une photo de l’article est introuvable/);

    await store.save("vipvisa", ID, new Uint8Array([1]));
    r2.failNext.push(403);
    expect(await images.send("vipvisa", [ID])).toMatch(
      /^Les photos n’ont pas pu être mises en ligne : /,
    );

    withoutR2Keys();
    expect(await onlineImages({ store }).send("vipvisa", [ID])).toMatch(
      /il manque les clés R2 dans le fichier \.env/,
    );
  });

  it("deletes a photo from the studio and from the bucket", async () => {
    await store.save("vipvisa", ID, new Uint8Array([1]));
    r2.objects.set(`blog/${ID}.webp`, { body: new Uint8Array([1]), contentType: "image/webp" });
    await removeBlogImages("vipvisa", [ID, "../secret"], { store, client });
    expect(await store.list()).toEqual([]);
    expect(r2.log).toEqual([`DELETE blog/${ID}.webp`]);
  });

  it("picks each site's bucket, overridable in .env", () => {
    expect(blogImageBucket("vipvisa", {})).toBe("vipvisa");
    expect(blogImageBucket("goexperience", {})).toBe("goexperience");
    expect(blogImageBucket("vipdestinations", {})).toBe("vipdestinations");
    expect(blogImageBucket("vipvisa", { R2_BUCKET_VIPVISA: "vv-test" })).toBe("vv-test");
    expect(blogImageBucket("goexperience", { R2_BUCKET: "ge-test" })).toBe("ge-test");
  });
});
