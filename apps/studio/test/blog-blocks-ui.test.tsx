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

describe("RichTextEditor: layout blocks (D2)", () => {
  it("adds an « Image + texte » block, its photo, its description, then puts the photo right", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "prompt").mockReturnValue(" Une plage ");
    const { html, pick, onImage } = setup();

    await user.click(await toolbarButton("Insérer un bloc Image + texte"));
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

    await user.click(await toolbarButton("Insérer un bloc Deux photos"));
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

  it("an image added from the toolbar goes after the block holding the cursor", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "prompt").mockReturnValue("Carte");
    const { html, pick } = setup("<p>Intro</p>", [B]);

    // The new block holds the cursor.
    await user.click(await toolbarButton("Insérer un bloc Image + texte"));
    pick(screen.getByRole("button", { name: "Insérer une image" }));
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
