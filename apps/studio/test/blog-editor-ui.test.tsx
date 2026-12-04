// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlogEditor, type EditorPost } from "../components/blog/blog-editor";
import type { SaveBlogResult } from "../lib/blog/draft";

type Save = (draft: unknown) => Promise<SaveBlogResult>;

// Tiptap needs a real browser layout; a text box stands in for it here, with a button that
// inserts an image the way the toolbar does (upload, then the image's address in the content).
vi.mock("../components/blog/rich-text-editor", () => ({
  RichTextEditor: (props: {
    value: string;
    onChange: (html: string) => void;
    label: string;
    readOnly?: boolean;
    onImage?: (file: File) => Promise<string | null>;
  }) => (
    <>
      <textarea
        aria-label={props.label}
        defaultValue={props.value}
        readOnly={props.readOnly}
        onChange={(event) => props.onChange(event.target.value)}
      />
      <button
        type="button"
        onClick={async () => {
          const src = await props.onImage?.(new File(["x"], "photo.jpg", { type: "image/jpeg" }));
          if (src) props.onChange(`${props.value}<img src="${src}">`);
        }}
      >
        Insérer une image (test)
      </button>
    </>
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
    versions: [
      { locale: "fr", id: "row-1", updatedAt: "2026-12-02T10:00:00.000Z", pending: false },
    ],
  }));

describe("BlogEditor: a new post", () => {
  it("has no slug field: the address is made from the title when saving", () => {
    render(<BlogEditor post={{ site: "vipvisa", versions: {} }} save={okSave()} />);
    expect(screen.queryByLabelText(/slug|Lien/i)).toBeNull();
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
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Brouillon enregistré."),
    );
    expect(save).toHaveBeenCalledWith({
      groupId: undefined,
      coverImage: null,
      site: "goexperience",
      versions: [
        expect.objectContaining({
          locale: "fr",
          title: "Un week-end à Istanbul",
          labels: ["Turquie", " ", " Week-end"],
          content: "<p>Bonjour</p>",
        }),
      ],
    });
    expect(replace).toHaveBeenCalledWith(null, "", "/blogs/g-42");
    // The site is fixed once saved; the next save sends the row it got.
    expect(screen.queryByLabelText("Site")).toBeNull();
    await user.type(screen.getByLabelText("Titre"), " (2)");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]![0]).toMatchObject({
      groupId: "g-42",
      versions: [
        { id: "row-1", updatedAt: "2026-12-02T10:00:00.000Z", title: "Un week-end à Istanbul (2)" },
      ],
    });
  });

  it("checks before sending, and shows the server's answer on the right tab", async () => {
    const user = userEvent.setup();
    const save = vi.fn<Save>(async () => ({
      ok: false,
      errors: {
        versions: { en: { title: "Le titre dépasse 200 caractères." } },
      },
    }));
    render(<BlogEditor post={{ site: "vipvisa", versions: {} }} save={save} />);

    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Le titre est obligatoire.")).toBeTruthy();

    await user.type(screen.getByLabelText("Titre"), "Guide");
    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    await user.click(screen.getByRole("button", { name: "Ajouter la version anglaise" }));
    await user.type(screen.getByLabelText("Titre"), "Guide");
    await user.click(screen.getByRole("tab", { name: /Français/ }));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(screen.getByText("Le titre dépasse 200 caractères.")).toBeTruthy());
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
        hasPending: false,
        title: "Visa guide",
        description: "d",
        labels: ["Tips"],
        date: "2026-12-01",
        content: "<p>One.</p>",
      },
    },
  };

  it("edits the online version apart: saved, it stays hidden on the site until published", async () => {
    const user = userEvent.setup();
    const save = vi.fn<Save>(async () => ({
      ok: true,
      groupId: "g-7",
      versions: [
        { locale: "fr", id: "row-fr", updatedAt: "2026-12-02T10:00:00.000Z", pending: false },
        { locale: "en", id: "row-en", updatedAt: "2026-12-02T10:00:00.000Z", pending: true },
      ],
    }));
    render(<BlogEditor post={post} save={save} />);

    expect(screen.getByText("VIP Visa · n8n")).toBeTruthy();
    expect(
      screen.getByRole("tab", { name: "Anglais · En ligne" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.getByText("En ligne sur VIP Visa.")).toBeTruthy();
    await user.type(screen.getByLabelText("Titre"), " 2027");
    expect(screen.getByRole("tab", { name: "Anglais · En ligne · modifié" })).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: /Français/ }));
    await user.click(screen.getByRole("button", { name: "Ajouter la version française" }));
    expect((screen.getByLabelText("Date affichée") as HTMLInputElement).value).toBe("2026-12-01");
    await user.type(screen.getByLabelText("Titre"), "Guide du visa");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![0]).toMatchObject({
      groupId: "g-7",
      versions: [
        { locale: "fr", title: "Guide du visa" },
        { locale: "en", id: "row-en", title: "Visa guide 2027" },
      ],
    });
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Enregistré. Les modifications d’une version en ligne restent invisibles sur le site jusqu’à « Publier ».",
      ),
    );
    // Saved, but still not on the site.
    expect(screen.getByRole("tab", { name: "Anglais · En ligne · modifié" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Français · Brouillon" })).toBeTruthy();
  });
});

describe("BlogEditor: images", () => {
  const ID = "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11";
  const photo = () => new File(["x"], "photo.jpg", { type: "image/jpeg" });
  const coverInput = () => document.querySelector<HTMLInputElement>('[data-testid="cover-file"]')!;

  it("chooses, shows and removes the cover, sent with the draft", async () => {
    const user = userEvent.setup();
    const save = okSave();
    const upload = vi.fn(async () => ({
      ok: true as const,
      src: `/blog-media/vipvisa/${ID}.webp`,
    }));
    render(<BlogEditor post={{ site: "vipvisa", versions: {} }} save={save} upload={upload} />);

    await user.upload(coverInput(), photo());
    const preview = await screen.findByAltText("Couverture actuelle");
    expect(preview.getAttribute("src")).toBe(`/blog-media/vipvisa/${ID}.webp`);
    expect(upload).toHaveBeenCalledWith("vipvisa", expect.any(File));
    // Its image is in vipvisa's bucket: the site can no longer change.
    expect((screen.getByLabelText("Site") as HTMLSelectElement).disabled).toBe(true);

    await user.type(screen.getByLabelText("Titre"), "Avec couverture");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![0]).toMatchObject({ coverImage: `/blog-media/vipvisa/${ID}.webp` });

    await user.click(screen.getByRole("button", { name: "Retirer la couverture" }));
    expect(screen.queryByAltText("Couverture actuelle")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]![0]).toMatchObject({ coverImage: null });
  });

  it("shows why an image was refused, and keeps the site free", async () => {
    const user = userEvent.setup();
    const upload = vi.fn(async () => ({
      ok: false as const,
      error: "Image trop lourde : 10 Mo au plus.",
    }));
    render(<BlogEditor post={{ site: "vipvisa", versions: {} }} save={okSave()} upload={upload} />);

    await user.upload(coverInput(), photo());
    expect(await screen.findByText("Image trop lourde : 10 Mo au plus.")).toBeTruthy();
    expect(screen.queryByAltText("Couverture actuelle")).toBeNull();
    expect((screen.getByLabelText("Site") as HTMLSelectElement).disabled).toBe(false);
  });

  it("sends images in the text to the chosen site, then fixes the site", async () => {
    const user = userEvent.setup();
    const upload = vi.fn(async () => ({
      ok: true as const,
      src: `/blog-media/goexperience/${ID}.webp`,
    }));
    render(<BlogEditor post={{ site: "vipvisa", versions: {} }} save={okSave()} upload={upload} />);

    await user.selectOptions(screen.getByLabelText("Site"), "goexperience");
    await user.click(screen.getByRole("button", { name: "Insérer une image (test)" }));
    await waitFor(() => expect(upload).toHaveBeenCalledWith("goexperience", expect.any(File)));
    await waitFor(() =>
      expect((screen.getByLabelText("Site") as HTMLSelectElement).disabled).toBe(true),
    );
    expect(screen.getByText(/Le site ne peut plus changer/)).toBeTruthy();
  });
});

describe("BlogEditor: translation", () => {
  type Translate = NonNullable<Parameters<typeof BlogEditor>[0]["translate"]>;
  const translated = vi.fn<Translate>(async () => ({
    ok: true,
    fields: {
      title: "Visa guide",
      description: "All you need.",
      labels: ["Schengen", "Guide"],
      content: "<p>Hello</p>",
      missingImages: 0,
      unsure: [],
    },
  }));
  const french: EditorPost = {
    groupId: "g-9",
    site: "vipvisa",
    versions: {
      fr: {
        id: "row-fr",
        updatedAt: "2026-12-03T09:00:00.000Z",
        locale: "fr",
        published: false,
        hasPending: false,
        title: "Guide du visa",
        description: "Tout savoir.",
        labels: ["Schengen", "Guide"],
        date: "2026-12-03",
        content: "<p>Bonjour</p>",
      },
    },
  };

  it("fills the missing version with the translation, for the team to reread and save", async () => {
    const user = userEvent.setup();
    const save = okSave("g-9");
    render(<BlogEditor post={french} save={save} translate={translated} />);

    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    await user.click(screen.getByRole("button", { name: "Traduire depuis la version française" }));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Traduction prête : relisez-la, puis enregistrez.",
      ),
    );
    expect(translated).toHaveBeenCalledWith({
      site: "vipvisa",
      from: "fr",
      to: "en",
      title: "Guide du visa",
      description: "Tout savoir.",
      labels: ["Schengen", "Guide"],
      content: "<p>Bonjour</p>",
    });
    expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("Visa guide");
    expect((screen.getByLabelText("Étiquettes") as HTMLInputElement).value).toBe("Schengen, Guide");
    expect((screen.getByLabelText("Date affichée") as HTMLInputElement).value).toBe("2026-12-03");
    expect(
      (screen.getByLabelText("Contenu de la version anglaise") as HTMLTextAreaElement).value,
    ).toBe("<p>Hello</p>");
    expect(save).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(
      (save.mock.calls[0]![0] as { versions: { locale: string }[] }).versions.map((v) => v.locale),
    ).toEqual(["fr", "en"]);
  });

  it("asks before replacing an existing version, and keeps it when the answer is no", async () => {
    const user = userEvent.setup();
    const withEnglish: EditorPost = {
      ...french,
      versions: {
        ...french.versions,
        en: {
          ...french.versions.fr!,
          id: "row-en",
          locale: "en",
          title: "Old title",
          content: "<p>Old</p>",
        },
      },
    };
    const confirm = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    render(<BlogEditor post={withEnglish} save={okSave()} translate={translated} />);
    await user.click(screen.getByRole("tab", { name: /Anglais/ }));

    await user.click(
      screen.getByRole("button", { name: "Retraduire depuis la version française" }),
    );
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(translated).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("Old title");

    await user.click(
      screen.getByRole("button", { name: "Retraduire depuis la version française" }),
    );
    await waitFor(() =>
      expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("Visa guide"),
    );
    // The text editor starts afresh with the new content.
    expect(
      (screen.getByLabelText("Contenu de la version anglaise") as HTMLTextAreaElement).value,
    ).toBe("<p>Hello</p>");
  });

  it("says which fields to check when the AI was unsure or lost an image", async () => {
    const user = userEvent.setup();
    const unsure = vi.fn<Translate>(async () => ({
      ok: true,
      fields: {
        title: "Visa Schengen",
        description: "",
        labels: [],
        content: "<p>Hello</p>",
        missingImages: 1,
        unsure: ["title", "labels"],
      },
    }));
    render(<BlogEditor post={french} save={okSave()} translate={unsure} />);
    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    await user.click(screen.getByRole("button", { name: "Traduire depuis la version française" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Traduction prête. À vérifier : le titre, les étiquettes (peut-être pas dans la bonne langue) ; 1 image(s) n’ont pas suivi, ajoutez-les. Relisez, puis enregistrez.",
      ),
    );
  });

  it("offers the missing language on the open tab, without looking for it", async () => {
    const user = userEvent.setup();
    const online: EditorPost = {
      groupId: "g-7",
      site: "vipvisa",
      versions: { en: { ...french.versions.fr!, id: "row-en", locale: "en", published: true } },
    };
    render(<BlogEditor post={online} save={okSave()} translate={translated} />);

    // An n8n post opens on its English tab: the French one is offered there.
    expect(screen.getByText("Cet article n’existe pas encore en français.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Traduire en français" }));
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: /Français/ }).getAttribute("aria-selected")).toBe(
        "true",
      ),
    );
    expect(translated).toHaveBeenCalledWith(expect.objectContaining({ from: "en", to: "fr" }));
    expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("Visa guide");
    expect(screen.queryByText(/n’existe pas encore/)).toBeNull();
  });

  it("can also start the other language empty from the open tab", async () => {
    const user = userEvent.setup();
    render(<BlogEditor post={french} save={okSave()} />);
    expect(screen.queryByRole("button", { name: /Traduire/ })).toBeNull(); // not set up
    await user.click(screen.getByRole("button", { name: "Écrire la version anglaise" }));
    expect(screen.getByRole("tab", { name: /Anglais/ }).getAttribute("aria-selected")).toBe("true");
    expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("");
  });

  it("shows why a translation failed, and changes nothing", async () => {
    const user = userEvent.setup();
    const failing = vi.fn<Translate>(async () => ({
      ok: false,
      error: "Le service de traduction refuse la clé du studio.",
    }));
    render(<BlogEditor post={french} save={okSave()} translate={failing} />);
    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    await user.click(screen.getByRole("button", { name: "Traduire depuis la version française" }));

    expect(
      await screen.findByText("Le service de traduction refuse la clé du studio."),
    ).toBeTruthy();
    expect(screen.getByText(/Pas encore de la version anglaise/)).toBeTruthy();
  });

  it("offers translation only when set up and from a version with a title", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<BlogEditor post={french} save={okSave()} />);
    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    expect(screen.queryByRole("button", { name: /Traduire/ })).toBeNull();
    unmount();

    // An n8n post online in English: the French version can be translated from it, and once the
    // French one has a title, the online one can be translated again (published with « Publier »).
    const online: EditorPost = {
      groupId: "g-7",
      site: "vipvisa",
      versions: { en: { ...french.versions.fr!, id: "row-en", locale: "en", published: true } },
    };
    render(<BlogEditor post={online} save={okSave()} translate={translated} />);
    expect(screen.queryByRole("button", { name: /Retraduire/ })).toBeNull();
    await user.click(screen.getByRole("tab", { name: /Français/ }));
    expect(
      screen.getByRole("button", { name: "Traduire depuis la version anglaise" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Ajouter la version française" }));
    await user.type(screen.getByLabelText("Titre"), "Guide");
    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    expect(
      screen.getByRole("button", { name: "Retraduire depuis la version française" }),
    ).toBeTruthy();
  });
});
