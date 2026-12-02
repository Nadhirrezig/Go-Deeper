// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlogEditor, type EditorPost } from "../components/blog/blog-editor";
import type { SaveBlogResult } from "../lib/blog/draft";

type Save = (draft: unknown) => Promise<SaveBlogResult>;

// Tiptap needs a real browser layout; a text box stands in for it here.
vi.mock("../components/blog/rich-text-editor", () => ({
  RichTextEditor: (props: {
    value: string;
    onChange: (html: string) => void;
    label: string;
    readOnly?: boolean;
  }) => (
    <textarea
      aria-label={props.label}
      defaultValue={props.value}
      readOnly={props.readOnly}
      onChange={(event) => props.onChange(event.target.value)}
    />
  ),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const okSave = (groupId = "g-1") =>
  vi.fn<Save>(async () => ({
    ok: true,
    groupId,
    versions: [{ locale: "fr", id: "row-1", updatedAt: "2026-12-02T10:00:00.000Z" }],
  }));

describe("BlogEditor: a new post", () => {
  it("makes the slug from the title until it is typed by hand", async () => {
    const user = userEvent.setup();
    render(<BlogEditor post={{ site: "vipvisa", versions: {} }} save={okSave()} />);
    const title = screen.getByLabelText("Titre");
    const slug = screen.getByLabelText("Lien (slug)") as HTMLInputElement;

    await user.type(title, "Visa Schengen : été 2027");
    expect(slug.value).toBe("visa-schengen-ete-2027");

    await user.clear(slug);
    await user.type(slug, "mon-lien");
    await user.type(title, " !");
    expect(slug.value).toBe("mon-lien");
  });

  it("saves the draft, then takes the post's address and keeps editing", async () => {
    const user = userEvent.setup();
    const save = okSave("g-42");
    const replace = vi.spyOn(window.history, "replaceState");
    render(<BlogEditor post={{ site: "vipvisa", versions: {} }} save={save} />);

    await user.selectOptions(screen.getByLabelText("Site"), "goexperience");
    await user.type(screen.getByLabelText("Titre"), "Un week-end à Istanbul");
    await user.type(screen.getByLabelText("Étiquettes"), "Turquie, , Week-end");
    await user.type(screen.getByLabelText("Contenu de la version française"), "<p>Bonjour</p>");
    await user.click(screen.getByRole("button", { name: "Enregistrer le brouillon" }));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Brouillon enregistré."),
    );
    expect(save).toHaveBeenCalledWith({
      groupId: undefined,
      site: "goexperience",
      versions: [
        expect.objectContaining({
          locale: "fr",
          title: "Un week-end à Istanbul",
          slug: "un-week-end-a-istanbul",
          labels: ["Turquie", " ", " Week-end"],
          content: "<p>Bonjour</p>",
        }),
      ],
    });
    expect(replace).toHaveBeenCalledWith(null, "", "/blogs/g-42");
    // The site is fixed once saved; the next save sends the row it got.
    expect(screen.queryByLabelText("Site")).toBeNull();
    await user.type(screen.getByLabelText("Titre"), " (2)");
    await user.click(screen.getByRole("button", { name: "Enregistrer le brouillon" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]![0]).toMatchObject({
      groupId: "g-42",
      versions: [
        { id: "row-1", updatedAt: "2026-12-02T10:00:00.000Z", slug: "un-week-end-a-istanbul" },
      ],
    });
  });

  it("checks before sending, and shows the server's answer on the right tab", async () => {
    const user = userEvent.setup();
    const save = vi.fn<Save>(async () => ({
      ok: false,
      errors: {
        versions: { en: { slug: "Ce lien est déjà pris par un autre article de ce site." } },
      },
    }));
    render(<BlogEditor post={{ site: "vipvisa", versions: {} }} save={save} />);

    await user.click(screen.getByRole("button", { name: "Enregistrer le brouillon" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Le titre est obligatoire.")).toBeTruthy();

    await user.type(screen.getByLabelText("Titre"), "Guide");
    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    await user.click(screen.getByRole("button", { name: "Ajouter la version anglaise" }));
    await user.type(screen.getByLabelText("Titre"), "Guide");
    await user.click(screen.getByRole("tab", { name: /Français/ }));
    await user.click(screen.getByRole("button", { name: "Enregistrer le brouillon" }));

    await waitFor(() =>
      expect(
        screen.getByText("Ce lien est déjà pris par un autre article de ce site."),
      ).toBeTruthy(),
    );
    expect(screen.getByRole("tab", { name: /Anglais/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: /Anglais.*à corriger/ })).toBeTruthy();
  });
});

describe("BlogEditor: an n8n post online in English", () => {
  const post: EditorPost = {
    groupId: "g-7",
    site: "vipvisa",
    source: "n8n",
    versions: {
      en: {
        id: "row-en",
        updatedAt: "2026-12-01T19:00:00.000Z",
        locale: "en",
        published: true,
        title: "Visa guide",
        slug: "visa-guide",
        description: "d",
        labels: ["Tips"],
        date: "2026-12-01",
        content: "<p>One.</p>",
      },
    },
  };

  it("shows the online version read-only and saves only the French draft", async () => {
    const user = userEvent.setup();
    const save = okSave("g-7");
    render(<BlogEditor post={post} save={save} />);

    expect(screen.getByText("VIP Visa · n8n")).toBeTruthy();
    expect(
      screen.getByRole("tab", { name: "Anglais · En ligne" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect((screen.getByLabelText("Titre") as HTMLInputElement).disabled).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Enregistrer le brouillon" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    await user.click(screen.getByRole("tab", { name: /Français/ }));
    await user.click(screen.getByRole("button", { name: "Ajouter la version française" }));
    expect((screen.getByLabelText("Date affichée") as HTMLInputElement).value).toBe("2026-12-01");
    await user.type(screen.getByLabelText("Titre"), "Guide du visa");
    await user.click(screen.getByRole("button", { name: "Enregistrer le brouillon" }));

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![0]).toMatchObject({
      groupId: "g-7",
      versions: [{ locale: "fr", title: "Guide du visa", slug: "guide-du-visa" }],
    });
    expect((save.mock.calls[0]![0] as { versions: unknown[] }).versions).toHaveLength(1);
  });
});
