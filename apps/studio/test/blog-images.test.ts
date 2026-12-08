import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import {
  BlogImageError,
  blogImageBucket,
  convertBlogImage,
  readBlogImage,
  uploadBlogImage,
} from "../lib/blog/image-upload";
import {
  checkImageFile,
  coverToSite,
  coverToStudio,
  hasStudioImage,
  keepPastedImages,
  toSiteImages,
  toStudioImages,
} from "../lib/blog/images";
import { createR2Client } from "../lib/r2/client";
import { createFakeR2 } from "./r2-fake";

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

describe("uploadBlogImage", () => {
  const config = {
    endpoint: "https://acc.r2.cloudflarestorage.com",
    bucket: "vipvisa",
    credentials: { accessKeyId: "AKID", secretAccessKey: "SECRET" },
  };

  it("stores the WebP as blog/<id>.webp in the site's bucket and gives its studio address", async () => {
    const r2 = createFakeR2({ bucket: "vipvisa" });
    const client = createR2Client(config, { fetch: r2.fetch, sleep: async () => {} });
    const image = await uploadBlogImage("vipvisa", file(await png(2000, 1000)), {
      client,
      newId: () => ID,
    });
    expect(image).toEqual({ src: `/blog-media/vipvisa/${ID}.webp`, width: 1600, height: 800 });
    expect(r2.log).toEqual([`PUT blog/${ID}.webp`]);
    expect(r2.objects.get(`blog/${ID}.webp`)?.contentType).toBe("image/webp");

    expect(await readBlogImage("vipvisa", ID, client)).toEqual(
      r2.objects.get(`blog/${ID}.webp`)!.body,
    );
    expect(await readBlogImage("vipvisa", OTHER, client)).toBeNull();
    expect(await readBlogImage("vipvisa", "../secret", client)).toBeNull();
  });

  it("refuses a heavy or unknown file before converting it", async () => {
    const r2 = createFakeR2({ bucket: "vipvisa" });
    const client = createR2Client(config, { fetch: r2.fetch, sleep: async () => {} });
    const heavy = {
      size: 11 * 1024 * 1024,
      type: "image/jpeg",
      arrayBuffer: async () => new ArrayBuffer(0),
    };
    await expect(uploadBlogImage("vipvisa", heavy, { client })).rejects.toThrow(
      "Image trop lourde",
    );
    await expect(
      uploadBlogImage("vipvisa", file(new Uint8Array([1]), "image/heic"), { client }),
    ).rejects.toThrow(/Format non pris en charge/);
    expect(r2.log).toEqual([]);
  });

  it("says when the studio has no R2 keys", async () => {
    vi.stubEnv("R2_ACCOUNT_ID", "");
    vi.stubEnv("R2_ACCESS_KEY_ID", "");
    vi.stubEnv("R2_SECRET_ACCESS_KEY", "");
    vi.stubEnv("R2_ENDPOINT", "");
    try {
      await expect(uploadBlogImage("vipvisa", file(await png(10, 10)))).rejects.toThrow(
        /stockage des images n’est pas configuré/,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("picks each site's bucket, overridable in .env", () => {
    expect(blogImageBucket("vipvisa", {})).toBe("vipvisa");
    expect(blogImageBucket("goexperience", {})).toBe("goexperience");
    expect(blogImageBucket("vipdestinations", {})).toBe("vipdestinations");
    expect(blogImageBucket("vipvisa", { R2_BUCKET_VIPVISA: "vv-test" })).toBe("vv-test");
    expect(blogImageBucket("goexperience", { R2_BUCKET: "ge-test" })).toBe("ge-test");
  });
});
