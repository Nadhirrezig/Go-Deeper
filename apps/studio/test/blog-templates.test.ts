import { describe, expect, it } from "vitest";
import { withoutEmptySections, withoutHints } from "../lib/blog/hints";
import { cleanBlogHtml, onlineHtml } from "../lib/blog/html";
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

describe("withoutEmptySections", () => {
  const empty = (text: string) => `<p ${hint(text)}></p>`;

  it("drops a section title over hints nobody wrote in, up to the next title of its level", () => {
    expect(
      withoutEmptySections(
        `<h2>Qui ?</h2>${empty("Les voyageurs.")}<p></p><h2>Documents</h2><ul><li>${empty("Un par ligne.")}</li></ul><h2>Délais</h2><p ${hint("Le délai.")}>Dix jours.</p>`,
      ),
    ).toBe(`<h2>Délais</h2><p ${hint("Le délai.")}>Dix jours.</p>`);
  });

  it("drops a section whose questions are all empty, keeps one with a written question", () => {
    const faq = (question: string) =>
      `<h2>Questions</h2><h3 ${hint("Une question ?")}>${question}</h3>${empty("La réponse.")}`;
    expect(withoutEmptySections(`<p>Intro.</p>${faq("")}`)).toBe("<p>Intro.</p>");
    expect(withoutEmptySections(faq("Combien ?"))).toBe(faq("Combien ?"));
    // A written subtitle over an empty part goes; its section, then empty, too.
    expect(withoutEmptySections(`<h2>Infos</h2><h3>Sous-titre</h3>${empty("x")}<h2>Fin</h2>`)).toBe(
      "<h2>Fin</h2>",
    );
  });

  it("keeps a section holding a photo block, or a title the team placed with no hint after it", () => {
    const block = `<div data-block="image-text" data-side="right"><div>${empty("Le conseil.")}</div><figure><img src="/api/r2/blog/x.webp" alt=""></figure></div>`;
    const html = `<h2>Conseil</h2>${block}<h2>Ma section</h2><h2>Autre</h2>${empty("x")}`;
    expect(withoutEmptySections(html)).toBe(`<h2>Conseil</h2>${block}<h2>Ma section</h2>`);
    expect(withoutEmptySections("<h2>Sans indication</h2><p></p>")).toBe(
      "<h2>Sans indication</h2><p></p>",
    );
  });
});

describe("hints when saving and going online", () => {
  it("keeps a paragraph's or a title's hint, escaped, and no other element's", () => {
    expect(
      cleanBlogHtml(
        `<p ${hint("Écrivez <ici> & là")}></p><h3 ${hint("Une question ?")}>Q</h3><strong ${hint("x")}>gras</strong>`,
      ),
    ).toBe(
      `<p ${hint("Écrivez &lt;ici&gt; &amp; là")}></p><h3 ${hint("Une question ?")}>Q</h3><strong>gras</strong>`,
    );
  });

  it("goes online without hints, the parts left empty, nor the empty lines they leave at the end", () => {
    expect(
      onlineHtml(
        cleanBlogHtml(
          `<h2>Infos</h2><p>Texte.</p><p></p><p ${hint("Dates, lieu.")}></p><p ${hint("La suite.")}><br></p>`,
        ),
      ),
    ).toBe("<h2>Infos</h2><p>Texte.</p>");
    expect(onlineHtml("<p>Rien à retirer.</p>")).toBe("<p>Rien à retirer.</p>");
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

      it(`${template.id} (${locale}): saved as it is; online, only its photo blocks and their titles stay`, () => {
        // A draft keeps its hints (the editor shows them again after a reload).
        expect(cleanBlogHtml(content)).toBe(content);
        const online = onlineHtml(cleanBlogHtml(content));
        expect(online).not.toContain("data-hint");
        expect(online).not.toMatch(/<p><\/p>|<li>|<h3>/);
        expect(online.match(/data-block=/g)?.length).toBe(content.match(/data-block=/g)?.length);
        // A title stays only over a photo block (its section is not empty).
        expect(online).not.toMatch(/<\/h2>(?!<div data-block=)/);
        expect(withoutHints(withoutEmptySections(content))).toBe(online);
      });
    }
  }
});
