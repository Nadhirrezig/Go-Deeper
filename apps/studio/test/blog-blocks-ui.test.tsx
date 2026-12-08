// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { RichTextEditor } from "../components/blog/rich-text-editor";

// The real editor (Tiptap) and its block views. jsdom has no layout: ProseMirror's measures of the
// text (to scroll to the cursor) get empty boxes.
beforeAll(() => {
  const empty = Object.assign([], { item: () => null }) as unknown as DOMRectList;
  Range.prototype.getClientRects = () => empty;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  document.elementFromPoint = () => null;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const A = "/blog-media/vipvisa/6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11.webp";
const B = "/blog-media/vipvisa/00000000-0000-4000-8000-000000000001.webp";
const photo = () => new File(["x"], "plage.jpg", { type: "image/jpeg" });

function setup(value = "<p>Intro</p>", answers: string[] = [A, B]) {
  const onChange = vi.fn<(html: string) => void>();
  const onImage = vi.fn(async () => answers.shift() ?? null);
  const view = render(
    <RichTextEditor
      value={value}
      onChange={onChange}
      label="Contenu"
      onImage={onImage}
      site="vipvisa"
    />,
  );
  const html = () => onChange.mock.lastCall?.[0] ?? "";
  /** Picks a file in the hidden file input next to a button. */
  const pick = (button: HTMLElement, file = photo()) => {
    const input = button.parentElement!.querySelector<HTMLInputElement>("input[type=file]")!;
    fireEvent.change(input, { target: { files: [file] } });
  };
  return { onImage, html, pick, view };
}

async function toolbarButton(name: string) {
  const button = await screen.findByRole("button", { name });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  return button;
}

/** Adds a block with the toolbar's "+ Ajouter" menu. */
async function addFromMenu(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await toolbarButton("Ajouter un bloc"));
  const menu = screen.getByRole("menu", { name: "Ajouter un bloc" });
  await user.click(within(menu).getByRole("menuitem", { name }));
}

/** The editor's own file input (the menu's "Image"). */
const imageInput = () =>
  document.querySelector<HTMLInputElement>(".rich-text-editor > input[type=file]")!;

describe("RichTextEditor: layout blocks (D2)", () => {
  it("adds an « Image + texte » block, its photo, its description, then puts the photo right", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "prompt").mockReturnValue(" Une plage ");
    const { html, pick, onImage } = setup();

    await addFromMenu(user, "Image + texte");
    // The editor keeps an empty paragraph at the end, to write after the block (not saved).
    expect(html()).toBe(
      '<p>Intro</p><div data-block="image-text" data-side="left"><div><p></p></div><figure></figure></div><p></p>',
    );
    const block = screen.getByText("Image + texte", { selector: "span" }).closest(".blog-block")!;
    expect(
      within(block as HTMLElement)
        .getByRole("button", { name: "Photo à gauche" })
        .getAttribute("aria-pressed"),
    ).toBe("true");

    pick(screen.getByRole("button", { name: "Ajouter une photo" }));
    await waitFor(() =>
      expect(html()).toBe(
        '<p>Intro</p><div data-block="image-text" data-side="left"><div><p></p></div>' +
          `<figure><img src="${A}" alt="Une plage"></figure></div><p></p>`,
      ),
    );
    expect(onImage).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("img", { name: "Une plage" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Photo à droite" }));
    expect(html()).toContain('<div data-block="image-text" data-side="right">');

    vi.mocked(window.prompt).mockReturnValue("Plage de Hammamet");
    await user.click(screen.getByRole("button", { name: "Description de la photo" }));
    expect(html()).toContain('alt="Plage de Hammamet"');
  });

  it("adds a « Deux photos » block: each photo in its place, with a caption", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "prompt").mockReturnValue("");
    const { html, pick } = setup();

    await addFromMenu(user, "Deux photos");
    expect(html()).toBe(
      '<p>Intro</p><div data-block="photos"><figure></figure><figure></figure></div><p></p>',
    );
    pick(screen.getByRole("button", { name: "Ajouter une photo (2 sur 2)" }));
    await waitFor(() =>
      expect(html()).toContain(`<figure></figure><figure><img src="${A}" alt=""></figure>`),
    );

    await user.type(
      screen.getByRole("textbox", { name: "Légende de la photo (2 sur 2)" }),
      "Sidi Bou",
    );
    expect(html()).toContain(
      `<figure><img src="${A}" alt=""><figcaption>Sidi Bou</figcaption></figure>`,
    );
    // Typing in a caption never reaches the text.
    expect(html()).toMatch(/^<p>Intro<\/p>/);

    await user.click(screen.getByRole("button", { name: "Supprimer le bloc Deux photos" }));
    expect(html()).not.toContain("data-block");
  });

  it("an image added from the menu goes after the block holding the cursor", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "prompt").mockReturnValue("Carte");
    const { html } = setup("<p>Intro</p>", [B]);

    // The new block holds the cursor.
    await addFromMenu(user, "Image + texte");
    await addFromMenu(user, "Image");
    fireEvent.change(imageInput(), { target: { files: [photo()] } });
    await waitFor(() =>
      expect(html()).toBe(
        '<p>Intro</p><div data-block="image-text" data-side="left"><div><p></p></div><figure></figure></div>' +
          `<img src="${B}" alt="Carte"><p></p>`,
      ),
    );
  });

  it("read only: no controls, and a place shown for a photo not added yet", async () => {
    render(
      <RichTextEditor
        readOnly
        value={
          '<div data-block="photos"><figure><img src="' +
          A +
          '" alt="Rue"><figcaption>Tunis</figcaption></figure><figure></figure></div>'
        }
        onChange={() => {}}
        label="Contenu"
      />,
    );
    expect(await screen.findByRole("img", { name: "Rue" })).toBeTruthy();
    expect(screen.getByText("Tunis").tagName).toBe("FIGCAPTION");
    expect(screen.getByText("Photo à ajouter")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("RichTextEditor: the « + » menu and the block handle (D3)", () => {
  it("lists the blocks with their drawings, moves with the arrows, closes with Escape", async () => {
    const user = userEvent.setup();
    setup();
    const add = await toolbarButton("Ajouter un bloc");
    await user.click(add);
    const menu = screen.getByRole("menu", { name: "Ajouter un bloc" });
    expect(add.getAttribute("aria-expanded")).toBe("true");
    // Each item: its drawing, then its name.
    const name = (item: Element | null) => item?.lastChild?.textContent;
    expect(within(menu).getAllByRole("menuitem").map(name)).toEqual([
      "Texte",
      "Titre de section",
      "Sous-titre de section",
      "Liste à puces",
      "Liste numérotée",
      "Citation",
      "Image",
      "Image + texte",
      "Deux photos",
    ]);
    expect(menu.querySelectorAll("svg")).toHaveLength(9);
    // Three a row: → next, ↓ the one below.
    expect(name(document.activeElement)).toBe("Texte");
    await user.keyboard("{ArrowRight}");
    expect(name(document.activeElement)).toBe("Titre de section");
    await user.keyboard("{ArrowDown}");
    expect(name(document.activeElement)).toBe("Liste numérotée");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(add);
  });

  it("adds a text block after the one holding the cursor, or in place of an empty paragraph", async () => {
    const user = userEvent.setup();
    const { html } = setup("<p>Intro</p><p>Fin</p>");
    await addFromMenu(user, "Titre de section");
    expect(html()).toBe("<p>Intro</p><h2></h2><p>Fin</p>");
    // The cursor is in the new title.
    await user.keyboard("Le visa");
    expect(html()).toBe("<p>Intro</p><h2>Le visa</h2><p>Fin</p>");

    await addFromMenu(user, "Liste à puces");
    await user.keyboard("Passeport");
    expect(html()).toBe("<p>Intro</p><h2>Le visa</h2><ul><li><p>Passeport</p></li></ul><p>Fin</p>");
  });

  it("does not count the empty line kept after a final block as a change", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(html: string) => void>();
    render(
      <RichTextEditor
        value="<p>Un</p><ul><li><p>Deux</p></li></ul>"
        onChange={onChange}
        label="Contenu"
      />,
    );
    const text = await screen.findByRole("textbox", { name: "Contenu" });
    await user.click(text);
    // The editor adds an empty line after the list, to write after it…
    await waitFor(() => expect(text.lastElementChild?.tagName).toBe("P"));
    // …which saving drops: the post has not changed.
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard("x");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("offers no photo block when the editor cannot upload", async () => {
    const user = userEvent.setup();
    render(<RichTextEditor value="<p>x</p>" onChange={() => {}} label="Contenu" />);
    await user.click(await toolbarButton("Ajouter un bloc"));
    const items = within(screen.getByRole("menu")).getAllByRole("menuitem");
    expect(items.map((item) => item.lastChild?.textContent)).not.toContain("Image");
    expect(items).toHaveLength(6);
  });

  it("moves the block holding the cursor with ↑ ↓, and with Alt+Maj+↑ / ↓", async () => {
    const user = userEvent.setup();
    const { html } = setup("<p>Un</p><p>Deux</p><p>Trois</p>");
    const up = await screen.findByRole("button", { name: "Monter le bloc" });
    const down = screen.getByRole("button", { name: "Descendre le bloc" });
    // The cursor starts in the first block: it cannot go up.
    expect((up as HTMLButtonElement).disabled).toBe(true);

    await user.click(down);
    expect(html()).toBe("<p>Deux</p><p>Un</p><p>Trois</p>");
    await user.click(down);
    expect(html()).toBe("<p>Deux</p><p>Trois</p><p>Un</p>");
    await waitFor(() => expect((down as HTMLButtonElement).disabled).toBe(true));

    const text = screen.getByRole("textbox", { name: "Contenu" });
    fireEvent.keyDown(text, { key: "ArrowUp", code: "ArrowUp", altKey: true, shiftKey: true });
    expect(html()).toBe("<p>Deux</p><p>Un</p><p>Trois</p>");
    fireEvent.keyDown(text, { key: "ArrowUp", code: "ArrowUp", altKey: true, shiftKey: true });
    expect(html()).toBe("<p>Un</p><p>Deux</p><p>Trois</p>");
    // « Annuler » undoes a move.
    await user.click(down);
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(html()).toBe("<p>Un</p><p>Deux</p><p>Trois</p>");
  });

  it("moves a layout block as a whole, its photos with it", async () => {
    const user = userEvent.setup();
    const block = `<div data-block="photos"><figure><img src="${A}" alt="Rue"></figure><figure></figure></div>`;
    const { html } = setup(`<p>Avant</p>${block}<p>Après</p>`);
    // The handle's "+" adds after the cursor's block: here, after "Avant".
    await user.click(await screen.findByRole("button", { name: "Ajouter un bloc ici" }));
    await user.click(
      within(screen.getByRole("menu", { name: "Ajouter un bloc" })).getByRole("menuitem", {
        name: "Image + texte",
      }),
    );
    expect(html()).toMatch(/^<p>Avant<\/p><div data-block="image-text"/);
    // The new block holds the cursor: down, it goes past the photos.
    await user.click(screen.getByRole("button", { name: "Descendre le bloc" }));
    expect(html()).toBe(
      `<p>Avant</p>${block}<div data-block="image-text" data-side="left"><div><p></p></div>` +
        "<figure></figure></div><p>Après</p>",
    );
  });
});
