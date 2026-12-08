// @vitest-environment jsdom
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { RichTextEditor } from "../components/blog/rich-text-editor";
import { TemplateGallery } from "../components/blog/template-gallery";
import { BLOG_TEMPLATES } from "../lib/blog/templates";

// The real editor (Tiptap). jsdom has no layout: ProseMirror's measures get empty boxes.
beforeAll(() => {
  const empty = Object.assign([], { item: () => null }) as unknown as DOMRectList;
  Range.prototype.getClientRects = () => empty;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  document.elementFromPoint = () => null;
});
afterEach(cleanup);

/** The editor of a RichTextEditor on the page, once created. */
async function editorOnPage() {
  const dom = await waitFor(() => {
    const found = document.querySelector<TiptapEditorHTMLElement>(".ProseMirror");
    expect(found?.editor).toBeTruthy();
    return found!;
  });
  return dom.editor!;
}

/** Puts the cursor at `from` (or selects to `to`) now: Tiptap's focus() waits for a frame. */
function place(editor: Awaited<ReturnType<typeof editorOnPage>>, from: number, to = from) {
  editor.commands.setTextSelection({ from, to });
  editor.view.focus();
}

/** The hints shown (the empty parts that carry one). */
const shownHints = () =>
  [...document.querySelectorAll(".blog-hint")].map((part) => part.getAttribute("data-hint"));

describe("templates in the editor", () => {
  for (const template of BLOG_TEMPLATES) {
    for (const locale of ["fr", "en"] as const) {
      it(`${template.id} (${locale}) reads exactly as the editor writes it`, async () => {
        const { content } = template.versions[locale];
        render(<RichTextEditor value={content} onChange={() => {}} label="Contenu" />);
        const editor = await editorOnPage();
        // So a version nobody wrote in reads as its template: the editor does not save it.
        expect(editor.getHTML()).toBe(content);
        expect(shownHints().length).toBe(content.split("data-hint=").length - 1);
      });
    }
  }

  it("shows a hint while its part is empty: typing hides it, a new line has none, emptied it is back", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(html: string) => void>();
    render(
      <RichTextEditor
        value='<h2>Documents</h2><p data-hint="Présentez le visa."></p><ul><li><p data-hint="Un document par ligne."></p></li></ul>'
        onChange={onChange}
        label="Contenu"
      />,
    );
    const editor = await editorOnPage();
    expect(shownHints()).toEqual(["Présentez le visa.", "Un document par ligne."]);

    // The cursor in the hinted paragraph (after the title: 11 + 2).
    place(editor, 12);
    await user.keyboard("Le visa");
    expect(shownHints()).toEqual(["Un document par ligne."]);
    // The editor keeps the hint on the part (the server drops it when saving).
    expect(onChange.mock.lastCall?.[0]).toMatch(
      /^<h2>Documents<\/h2><p data-hint="Présentez le visa.">Le visa<\/p><ul><li><p data-hint="Un document par ligne."><\/p><\/li><\/ul>/,
    );

    await user.keyboard("{Enter}Suite");
    expect(onChange.mock.lastCall?.[0]).toContain(
      '<p data-hint="Présentez le visa.">Le visa</p><p>Suite</p>',
    );
    expect(shownHints()).toEqual(["Un document par ligne."]);

    // Emptied, the part shows its hint again.
    place(editor, 12, 19);
    await user.keyboard("{Backspace}");
    expect(shownHints()).toEqual(["Présentez le visa.", "Un document par ligne."]);
  });

  it("gives a new list item no hint", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(html: string) => void>();
    render(
      <RichTextEditor
        value='<ul><li><p data-hint="Un document par ligne."></p></li></ul>'
        onChange={onChange}
        label="Contenu"
      />,
    );
    const editor = await editorOnPage();
    place(editor, 3);
    await user.keyboard("Passeport{Enter}");
    // (The editor keeps an empty line after a final list: not saved.)
    expect(onChange.mock.lastCall?.[0]).toBe(
      '<ul><li><p data-hint="Un document par ligne.">Passeport</p></li><li><p></p></li></ul><p></p>',
    );
    expect(shownHints()).toEqual([]);
  });
});

describe("TemplateGallery", () => {
  it("offers each template on its site, and « Page blanche » on the list's site", () => {
    render(<TemplateGallery site="goexperience" />);
    expect(screen.getByRole("heading", { level: 1, name: "Nouvel article" })).toBeTruthy();
    const cards = within(screen.getByRole("list", { name: "Modèles" })).getAllByRole("link");
    expect(
      cards.map((card) => [
        card.getAttribute("href"),
        card.textContent?.includes("Pour ") ? card.querySelector("[id$=-site]")?.textContent : "",
      ]),
    ).toEqual([
      ["/blogs/new?modele=guide-visa", "Pour VIP Visa"],
      ["/blogs/new?modele=recit-de-voyage", "Pour GO Experience"],
      ["/blogs/new?modele=evenement", "Pour VIP Destinations"],
      ["/blogs/new?modele=vierge&site=goexperience", "Pour GO Experience"],
    ]);
    // Each card is named by its template, described by its summary and site.
    const guide = screen.getByRole("link", { name: "Guide visa" });
    expect(guide.getAttribute("aria-describedby")).toBe("guide-visa-summary guide-visa-site");
    expect(screen.getByRole("link", { name: "Page blanche" })).toBeTruthy();
  });

  it("lets « Page blanche » choose its site when the list has no site filter", () => {
    render(<TemplateGallery />);
    const blank = screen.getByRole("link", { name: "Page blanche" });
    expect(blank.getAttribute("href")).toBe("/blogs/new?modele=vierge");
    expect(blank.textContent).toContain("Site au choix");
  });
});
