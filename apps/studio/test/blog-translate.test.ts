import { describe, expect, it, vi } from "vitest";
import {
  BlogTranslateError,
  protectBlocks,
  protectImages,
  readTranslateInput,
  readTranslation,
  restoreBlocks,
  restoreImages,
  translateBlogVersion,
  translateConfigFromEnv,
  translateText,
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

describe("protectBlocks / restoreBlocks", () => {
  const RIGHT = '<div data-block="image-text" data-side="right">';
  const PHOTOS = '<div data-block="photos">';

  it("sends blocks as numbered markers: the AI never sees their settings", () => {
    const html = `<p>a</p>${RIGHT}<div><p>b</p></div><figure></figure></div>${PHOTOS}<figure></figure></div>`;
    const sent = protectBlocks(html);
    expect(sent).toEqual({
      html: '<p>a</p><div data-block="1"><div><p>b</p></div><figure></figure></div><div data-block="2"><figure></figure></div>',
      tags: [RIGHT, PHOTOS],
    });
    expect(restoreBlocks(sent.html, sent.tags)).toEqual({ html, missing: 0 });
  });

  it("makes unknown or repeated markers plain <div>s, and counts the blocks lost", () => {
    expect(
      restoreBlocks(
        '<div data-block="1"><p>x</p></div><div data-block="1"><p>y</p></div><div data-block="right"></div>',
        [RIGHT, PHOTOS],
      ),
    ).toEqual({ html: `${RIGHT}<p>x</p></div><div><p>y</p></div><div></div>`, missing: 1 });
  });
});

const input = {
  site: "vipvisa" as const,
  from: "fr" as const,
  to: "en" as const,
  title: "Guide du visa",
  description: "Tout savoir.",
  labels: ["Schengen", " Guide "],
  content: `<h2>Documents</h2><img src="${A}" alt="Carte">`,
};
const config = { url: "https://n8n.example/webhook/translate", key: "k3y" };

type Fetch = typeof globalThis.fetch;
/** A stand-in for the workflow: answers each text from `answers`, as the Respond node does. */
function workflow(answers: Record<string, { language?: string; output: string }>) {
  return vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const { text } = JSON.parse(init!.body as string) as { text: string };
    const answer = answers[text];
    return answer
      ? Response.json(answer)
      : Response.json({ message: "no answer" }, { status: 500 });
  });
}

describe("readTranslation", () => {
  it("reads every shape n8n may answer with", () => {
    const expected = { text: "Hello, how are you?", locale: "en" };
    const inner = { language: "english", output: "Hello, how are you?" };
    expect(readTranslation(inner)).toEqual(expected);
    expect(readTranslation({ output: inner })).toEqual(expected);
    expect(readTranslation([{ output: inner }])).toEqual(expected);
    expect(readTranslation([inner])).toEqual(expected);
  });

  it("knows the language names, drops a 'Detected language' line, and needs a text", () => {
    expect(readTranslation({ language: "French", output: "Bonjour" }).locale).toBe("fr");
    expect(readTranslation({ language: "klingon", output: "x" }).locale).toBeNull();
    expect(readTranslation({ output: "x" }).locale).toBeNull();
    expect(readTranslation({ output: "Detected language: English\n\nBonjour à tous" }).text).toBe(
      "Bonjour à tous",
    );
    for (const bad of [null, "text", {}, { output: 3 }, [{ a: 1 }, { b: 2 }], { output: {} }]) {
      expect(() => readTranslation(bad)).toThrow(/incomplète/);
    }
  });
});

describe("translateBlogVersion", () => {
  it("translates each field in its own call and puts the version together", async () => {
    const fetch = workflow({
      "Guide du visa": { language: "english", output: "Visa guide" },
      "Tout savoir.": { language: "english", output: "All you need." },
      "Schengen, Guide": { language: "english", output: "Schengen,  Guide ," },
      '<h2>Documents</h2><img data-image="1" alt="Carte">': {
        language: "english",
        output: '<h2>Documents</h2><img data-image="1" alt="Map">',
      },
    });
    const result = await translateBlogVersion(input, config, { fetch: fetch as Fetch });

    expect(result).toEqual({
      title: "Visa guide",
      description: "All you need.",
      labels: ["Schengen", "Guide"],
      content: `<h2>Documents</h2><img src="${A}" alt="Map">`,
      missingImages: 0,
      missingBlocks: 0,
      unsure: [],
    });
    expect(fetch).toHaveBeenCalledTimes(4);
    for (const [url, init] of fetch.mock.calls) {
      expect(url).toBe(config.url);
      expect(new Headers(init!.headers).get("X-Studio-Key")).toBe("k3y");
      expect(JSON.parse(init!.body as string)).toMatchObject({ from: "fr", to: "en" });
    }
    // The AI never sees an image address.
    expect(fetch.mock.calls.some(([, init]) => (init!.body as string).includes("blog-media"))).toBe(
      false,
    );
  });

  it("sends no call for an empty field", async () => {
    const fetch = workflow({ "Guide du visa": { language: "english", output: "Visa guide" } });
    const result = await translateBlogVersion(
      { ...input, description: " ", labels: [], content: "" },
      config,
      { fetch: fetch as Fetch },
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ title: "Visa guide", description: "", labels: [], content: "" });
  });

  it("sends no template hint, nor the parts left empty under one (D4)", async () => {
    const fetch = workflow({
      "Guide du visa": { language: "english", output: "Visa guide" },
      "<h2>Documents</h2><ul><li><p>Passeport</p></li></ul>": {
        language: "english",
        output: "<h2>Documents</h2><ul><li><p>Passport</p></li></ul>",
      },
    });
    const result = await translateBlogVersion(
      {
        ...input,
        description: "",
        labels: [],
        content:
          '<p data-hint="Une introduction."></p><h2>Documents</h2><ul><li><p data-hint="Un document par ligne.">Passeport</p></li></ul><ol><li><p data-hint="Une étape."></p></li></ol>',
      },
      config,
      { fetch: fetch as Fetch },
    );
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.content).toBe("<h2>Documents</h2><ul><li><p>Passport</p></li></ul>");
  });

  it("names the fields the AI wrote in another language than asked", async () => {
    const fetch = workflow({
      "Visa Schengen": { language: "french", output: "Visa Schengen" },
      "<p>Bonjour</p>": { language: "english", output: "<p>Hello</p>" },
    });
    const result = await translateBlogVersion(
      { ...input, title: "Visa Schengen", description: "", labels: [], content: "<p>Bonjour</p>" },
      config,
      { fetch: fetch as Fetch },
    );
    expect(result.unsure).toEqual(["title"]);
    expect(result.title).toBe("Visa Schengen");
  });

  it("counts the images the translation lost", async () => {
    const fetch = workflow({
      "Guide du visa": { language: "english", output: "Visa guide" },
      '<h2>Documents</h2><img data-image="1" alt="Carte">': {
        language: "english",
        output: "<h2>Documents</h2>",
      },
    });
    const result = await translateBlogVersion({ ...input, description: "", labels: [] }, config, {
      fetch: fetch as Fetch,
    });
    expect(result).toMatchObject({ content: "<h2>Documents</h2>", missingImages: 1 });
  });

  it("translates a block's text and caption, and puts back its settings and photo", async () => {
    const block = (text: string, alt: string, caption: string) =>
      `<div data-block="1"><div><p>${text}</p></div><figure><img data-image="1" alt="${alt}">` +
      `<figcaption>${caption}</figcaption></figure></div>`;
    const fetch = workflow({
      "Guide du visa": { language: "english", output: "Visa guide" },
      [block("Bonjour", "Plage", "Tunis")]: {
        language: "english",
        output: block("Hello", "Beach", "Tunis"),
      },
    });
    const content =
      `<div data-block="image-text" data-side="right"><div><p>Bonjour</p></div>` +
      `<figure><img src="${A}" alt="Plage"><figcaption>Tunis</figcaption></figure></div>`;
    const result = await translateBlogVersion(
      { ...input, description: "", labels: [], content },
      config,
      { fetch: fetch as Fetch },
    );
    expect(result).toMatchObject({
      content:
        `<div data-block="image-text" data-side="right"><div><p>Hello</p></div>` +
        `<figure><img src="${A}" alt="Beach"><figcaption>Tunis</figcaption></figure></div>`,
      missingImages: 0,
      missingBlocks: 0,
    });
    expect(fetch.mock.calls.some(([, init]) => (init!.body as string).includes("right"))).toBe(
      false,
    );
  });

  it("counts the blocks the translation lost", async () => {
    const fetch = workflow({
      "Guide du visa": { language: "english", output: "Visa guide" },
      '<div data-block="1"><div><p>Bonjour</p></div><figure></figure></div>': {
        language: "english",
        output: "<div><p>Hello</p></div><figure></figure>",
      },
    });
    const result = await translateBlogVersion(
      {
        ...input,
        description: "",
        labels: [],
        content:
          '<div data-block="image-text" data-side="left"><div><p>Bonjour</p></div><figure></figure></div>',
      },
      config,
      { fetch: fetch as Fetch },
    );
    expect(result).toMatchObject({ missingBlocks: 1, missingImages: 0 });
  });

  it("needs a translated title", async () => {
    const fetch = workflow({ "Guide du visa": { language: "english", output: "  " } });
    await expect(
      translateBlogVersion({ ...input, description: "", labels: [], content: "" }, config, {
        fetch: fetch as Fetch,
      }),
    ).rejects.toThrow(/incomplète/);
  });
});

describe("translateText", () => {
  const one = { text: "Bonjour", from: "fr" as const, to: "en" as const };
  const answering = (status: number, body: unknown) =>
    vi.fn(async () => Response.json(body, { status })) as unknown as Fetch;

  it("explains each failure in French", async () => {
    const cases: [Fetch, RegExp][] = [
      [answering(401, {}), /refuse la clé/],
      [answering(403, {}), /refuse la clé/],
      [answering(404, {}), /introuvable/],
      [answering(500, {}), /a échoué \(500\)/],
      [answering(200, { language: "english" }), /incomplète/],
      [
        (() => {
          throw new TypeError("fetch failed");
        }) as unknown as Fetch,
        /ne répond pas/,
      ],
    ];
    for (const [fetch, message] of cases) {
      await expect(translateText(one, config, { fetch })).rejects.toThrow(message);
    }
  });

  it("gives up after the time limit", async () => {
    const never = ((_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
      })) as Fetch;
    await expect(translateText(one, config, { fetch: never, timeoutMs: 20 })).rejects.toThrow(
      new BlogTranslateError("La traduction a pris trop de temps : réessayez."),
    );
  });
});

describe("translateConfigFromEnv / readTranslateInput", () => {
  it("needs both the address and the key", () => {
    expect(translateConfigFromEnv({ BLOG_TRANSLATE_URL: config.url })).toBeNull();
    expect(translateConfigFromEnv({ BLOG_TRANSLATE_KEY: "k3y" })).toBeNull();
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
