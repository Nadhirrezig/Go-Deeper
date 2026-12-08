import { describe, expect, it } from "vitest";
import { withoutHints } from "../lib/blog/hints";
import { cleanBlogHtml } from "../lib/blog/html";
import {
  BLANK_TEMPLATE,
  BLOG_TEMPLATE_IDS,
  BLOG_TEMPLATES,
  findBlogTemplate,
} from "../lib/blog/templates";

const hint = (text: string) => `data-hint="${text}"`;

describe("withoutHints", () => {
  it("drops a hinted paragraph or title left empty, and keeps what was written without its hint", () => {
    expect(
      withoutHints(
        `<p ${hint("Intro")}></p><h2>Documents</h2><p ${hint("Qui ?")}>Les Tunisiens.</p><h3 ${hint("Une question ?")}></h3><p ${hint("La réponse.")}><br></p>`,
      ),
    ).toBe("<h2>Documents</h2><p>Les Tunisiens.</p>");
  });

  it("drops a hinted list item left empty, and its list when no item is left", () => {
    expect(
      withoutHints(
        `<ul><li><p ${hint("Un document par ligne.")}>Passeport</p></li><li><p></p></li></ul><ol><li><p ${hint("Une étape.")}></p></li></ol>`,
      ),
    ).toBe("<ul><li><p>Passeport</p></li><li><p></p></li></ul>");
  });

  it("keeps a block's empty text and its photo places", () => {
    expect(
      withoutHints(
        `<div data-block="image-text" data-side="right"><div><p ${hint("Le conseil.")}></p></div><figure></figure></div>`,
      ),
    ).toBe('<div data-block="image-text" data-side="right"><div></div><figure></figure></div>');
  });

  it("leaves HTML without hints as it is, text that reads like a hint included", () => {
    const html = '<p>Écrire data-hint="x" ici</p><ul><li><p></p></li></ul><p></p>';
    expect(withoutHints(html)).toBe(html);
    expect(withoutHints(`<p>data-hint="x" <em ${hint("y")}>z</em></p>`)).toBe(
      '<p>data-hint="x" <em>z</em></p>',
    );
  });
});

describe("the starting templates", () => {
  it("are found by their address; « Page blanche » and anything else are not templates", () => {
    expect(BLOG_TEMPLATES.map((template) => template.id)).toEqual([...BLOG_TEMPLATE_IDS]);
    for (const id of BLOG_TEMPLATE_IDS) expect(findBlogTemplate(id)?.id).toBe(id);
    expect(findBlogTemplate(BLANK_TEMPLATE)).toBeUndefined();
    expect(findBlogTemplate("autre")).toBeUndefined();
    expect(findBlogTemplate(["guide-visa"])).toBeUndefined();
  });

  for (const template of BLOG_TEMPLATES) {
    for (const locale of ["fr", "en"] as const) {
      const { hints, content } = template.versions[locale];
      const texts = [
        ...Object.values(hints),
        ...[...content.matchAll(/data-hint="([^"]*)"/g)].map((match) => match[1]!),
        ...[...content.matchAll(/<h2>([^<]*)<\/h2>/g)].map((match) => match[1]!),
      ];

      it(`${template.id} (${locale}): hints and titles a browser writes as they are`, () => {
        expect(Object.values(hints).every((text) => text.trim().length > 0)).toBe(true);
        expect(texts.length).toBeGreaterThan(6);
        for (const text of texts) expect(text).not.toMatch(/[<>&" ]/);
      });

      it(`${template.id} (${locale}): saved untouched, only its titles and photo blocks stay`, () => {
        const saved = cleanBlogHtml(content);
        expect(saved).not.toContain("data-hint");
        expect(saved).not.toMatch(/<p><\/p>|<li>|<h3>/);
        expect(saved.match(/<h2>/g)?.length).toBe(content.match(/<h2>/g)?.length);
        expect(saved.match(/data-block=/g)?.length).toBe(content.match(/data-block=/g)?.length);
        expect(withoutHints(content)).toBe(saved);
      });
    }
  }
});
