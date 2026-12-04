import { describe, expect, it, vi } from "vitest";
import {
  BlogTranslateError,
  protectImages,
  readTranslateInput,
  restoreImages,
  translateBlogVersion,
  translateConfigFromEnv,
} from "../lib/blog/translate";

const A = "/blog-media/vipvisa/6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11.webp";
const B = "/blog-media/vipvisa/00000000-0000-4000-8000-000000000001.webp";

describe("protectImages / restoreImages", () => {
  it("sends images as numbered markers and puts them back with the translated alt", () => {
    const html = `<p>Carte :</p><img src="${A}" alt="Carte des pays"><p>Fin</p><img src="${B}">`;
    const sent = protectImages(html);
    expect(sent).toEqual({
      html: `<p>Carte :</p><img data-image="1" alt="Carte des pays"><p>Fin</p><img data-image="2">`,
      sources: [A, B],
    });
    const back = restoreImages(
      `<p>Map:</p><img alt="Map of the countries" data-image="1"><p>End</p><img data-image="2">`,
      sent.sources,
    );
    expect(back).toEqual({
      html: `<p>Map:</p><img src="${A}" alt="Map of the countries"><p>End</p><img src="${B}" alt="">`,
      missing: 0,
    });
  });

  it("drops unknown or repeated markers and any other image, and counts lost ones", () => {
    const back = restoreImages(
      `<img data-image="2"><img data-image="2"><img data-image="9"><img src="https://evil.example/x.png">`,
      [A, B],
    );
    expect(back).toEqual({ html: `<img src="${B}" alt="">`, missing: 1 });
  });
});

const input = {
  site: "vipvisa" as const,
  from: "fr" as const,
  to: "en" as const,
  title: "Guide du visa",
  description: "Tout savoir.",
  labels: ["Schengen"],
  content: `<h2>Documents</h2><img src="${A}" alt="Carte">`,
};
const config = { url: "https://n8n.example/webhook/studio-blog-translate", key: "k3y" };

const answering = (status: number, body: unknown) =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    Response.json(body, { status }),
  );

describe("translateBlogVersion", () => {
  it("posts the version with the key and returns the translation, images restored", async () => {
    const fetch = answering(200, {
      title: " Visa guide ",
      description: "All you need.",
      labels: ["Schengen ", " "],
      content: `<h2>Documents</h2><img data-image="1" alt="Map">`,
    });
    const result = await translateBlogVersion(input, config, {
      fetch: fetch as typeof globalThis.fetch,
    });

    expect(result).toEqual({
      title: "Visa guide",
      description: "All you need.",
      labels: ["Schengen"],
      content: `<h2>Documents</h2><img src="${A}" alt="Map">`,
      missingImages: 0,
    });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(config.url);
    expect(new Headers(init!.headers).get("x-studio-key")).toBe("k3y");
    expect(JSON.parse(init!.body as string)).toEqual({
      version: 1,
      site: "vipvisa",
      from: "fr",
      to: "en",
      title: "Guide du visa",
      description: "Tout savoir.",
      labels: ["Schengen"],
      content: `<h2>Documents</h2><img data-image="1" alt="Carte">`,
    });
  });

  it("accepts n8n's answer wrapped in a one-item list", async () => {
    const fetch = answering(200, [
      { title: "T", description: "", labels: [], content: "<p>x</p>" },
    ]);
    const result = await translateBlogVersion({ ...input, content: "<p>x</p>" }, config, {
      fetch: fetch as typeof globalThis.fetch,
    });
    expect(result.title).toBe("T");
  });

  it("explains each failure in French", async () => {
    const cases: [ReturnType<typeof answering> | (() => never), RegExp][] = [
      [answering(401, {}), /refuse la clé/],
      [answering(404, {}), /introuvable/],
      [answering(500, {}), /a échoué \(500\)/],
      [answering(200, { title: "", description: "", labels: [], content: "" }), /incomplète/],
      [answering(200, "not json"), /incomplète/],
      [
        () => {
          throw new TypeError("fetch failed");
        },
        /ne répond pas/,
      ],
    ];
    for (const [fetch, message] of cases) {
      await expect(
        translateBlogVersion(input, config, { fetch: fetch as unknown as typeof globalThis.fetch }),
      ).rejects.toThrow(message);
    }
  });

  it("gives up after the time limit", async () => {
    const never = (_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
      });
    await expect(
      translateBlogVersion(input, config, {
        fetch: never as typeof globalThis.fetch,
        timeoutMs: 20,
      }),
    ).rejects.toThrow(new BlogTranslateError("La traduction a pris trop de temps : réessayez."));
  });
});

describe("translateConfigFromEnv / readTranslateInput", () => {
  it("needs both the address and the key", () => {
    expect(translateConfigFromEnv({ BLOG_TRANSLATE_URL: config.url })).toBeNull();
    expect(
      translateConfigFromEnv({ BLOG_TRANSLATE_URL: ` ${config.url} `, BLOG_TRANSLATE_KEY: "k3y" }),
    ).toEqual(config);
  });

  it("accepts a well-formed request only", () => {
    expect(readTranslateInput(input)).toEqual(input);
    expect(readTranslateInput({ ...input, to: "fr" })).toBeNull();
    expect(readTranslateInput({ ...input, site: "other" })).toBeNull();
    expect(readTranslateInput({ ...input, labels: "a" })).toBeNull();
    expect(readTranslateInput(null)).toBeNull();
  });
});
