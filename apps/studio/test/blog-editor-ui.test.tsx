// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BlogLocale } from "@vipgroup/shared";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BlogEditor, type EditorPost } from "../components/blog/blog-editor";
import type { SaveBlogResult } from "../lib/blog/draft";
import type { BlogEditorActions, BlogEditorResult } from "../lib/blog/editor-view";
import { BLOG_TEMPLATES, findBlogTemplate } from "../lib/blog/templates";
import type { TranslateResult } from "../lib/blog/translate";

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

// jsdom has no modal dialogs: opening one just sets its `open` attribute.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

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
      uploads: [],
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

  it("names the page after the post: breadcrumb and browser tab, also once saved", async () => {
    const user = userEvent.setup();
    render(<BlogEditor post={{ site: "vipvisa", versions: {} }} save={okSave("g-5")} />);
    const current = () =>
      within(screen.getByRole("navigation", { name: "Fil d’Ariane" })).getByText(
        (_, element) => element?.getAttribute("aria-current") === "page",
      );
    expect(current().textContent).toBe("Nouvel article");
    expect(document.title).toBe("Nouvel article — VipGroup Studio");

    await user.type(screen.getByLabelText("Titre"), "Escapade à Tozeur");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Brouillon enregistré."),
    );
    expect(current().textContent).toBe("Escapade à Tozeur");
    expect(document.title).toBe("Escapade à Tozeur — VipGroup Studio");
    const blogs = screen.getByRole("link", { name: "Blogs" });
    expect(blogs.getAttribute("href")).toBe("/blogs");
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
    await user.click(screen.getByRole("button", { name: "Écrire la version anglaise vous-même" }));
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
    await user.click(screen.getByRole("button", { name: "Écrire la version française vous-même" }));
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
    // The upload is reported once, so the server can drop it should the post not keep it.
    expect(save.mock.calls[0]![0]).toMatchObject({
      coverImage: `/blog-media/vipvisa/${ID}.webp`,
      uploads: [`/blog-media/vipvisa/${ID}.webp`],
    });

    await user.click(screen.getByRole("button", { name: "Retirer la couverture" }));
    expect(screen.queryByAltText("Couverture actuelle")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]![0]).toMatchObject({ coverImage: null, uploads: [] });
  });

  it("reports the images uploaded since the last save with a confirmed action", async () => {
    const user = userEvent.setup();
    const upload = vi.fn(async () => ({
      ok: true as const,
      src: `/blog-media/vipvisa/${ID}.webp`,
    }));
    const deletePost = vi.fn<(input: unknown) => Promise<BlogEditorResult>>(async () => ({
      ok: true,
      post: null,
    }));
    const noop = vi.fn<(input: unknown) => Promise<BlogEditorResult>>();
    const post: EditorPost = {
      groupId: "g-1",
      site: "vipvisa",
      source: "studio",
      coverImage: null,
      versions: {
        fr: {
          id: "row-fr",
          updatedAt: "2026-12-03T09:00:00.000Z",
          locale: "fr",
          published: false,
          hasPending: false,
          title: "Guide",
          description: "",
          labels: [],
          date: "2026-12-03",
          content: "<p>Bonjour</p>",
        },
      },
    };
    render(
      <BlogEditor
        post={post}
        save={okSave("g-1")}
        upload={upload}
        leave={vi.fn()}
        actions={{
          publish: noop,
          unpublish: noop,
          discard: noop,
          deleteVersion: noop,
          deletePost,
        }}
      />,
    );
    await user.upload(coverInput(), photo());
    await screen.findByAltText("Couverture actuelle");
    await user.click(screen.getByRole("button", { name: "Supprimer l’article" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Supprimer l’article" }),
    );
    await waitFor(() =>
      expect(deletePost).toHaveBeenCalledWith({
        groupId: "g-1",
        uploads: [`/blog-media/vipvisa/${ID}.webp`],
      }),
    );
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

describe("BlogEditor: translation, one button", () => {
  type Translate = NonNullable<Parameters<typeof BlogEditor>[0]["translate"]>;
  const answer: TranslateResult = {
    title: "Visa guide",
    description: "All you need.",
    labels: ["Schengen", "Guide"],
    content: "<p>Hello</p>",
    missingImages: 0,
    missingBlocks: 0,
    unsure: [],
  };
  const translated = (fields: Partial<TranslateResult> = {}) =>
    vi.fn<Translate>(async () => ({ ok: true, fields: { ...answer, ...fields } }));
  /** Answers with a row for each version sent; `pending` for the online ones it names. */
  const echoSave = (groupId: string, pending: BlogLocale[] = []) =>
    vi.fn<Save>(async (draft) => ({
      ok: true,
      groupId,
      versions: (draft as { versions: { locale: BlogLocale; id?: string }[] }).versions.map(
        (version) => ({
          locale: version.locale,
          id: version.id ?? `row-${version.locale}`,
          updatedAt: "2026-12-04T10:00:00.000Z",
          pending: pending.includes(version.locale),
        }),
      ),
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
  const dialog = () => screen.getByRole("dialog");

  it("translates the open version into the other language, then saves the post", async () => {
    const user = userEvent.setup();
    const translate = translated();
    const save = echoSave("g-9");
    render(<BlogEditor post={french} save={save} translate={translate} />);

    expect(screen.getByRole("tab", { name: "Anglais · à créer" })).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Traduire la version française en anglais" }),
    );

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Traduction enregistrée en brouillon : relisez-la.",
      ),
    );
    expect(translate).toHaveBeenCalledWith({
      site: "vipvisa",
      from: "fr",
      to: "en",
      title: "Guide du visa",
      description: "Tout savoir.",
      labels: ["Schengen", "Guide"],
      content: "<p>Bonjour</p>",
    });
    // The new version is open, filled from the answer, and saved with the other one.
    expect(
      screen.getByRole("tab", { name: "Anglais · Brouillon" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("Visa guide");
    expect((screen.getByLabelText("Étiquettes") as HTMLInputElement).value).toBe("Schengen, Guide");
    expect((screen.getByLabelText("Date affichée") as HTMLInputElement).value).toBe("2026-12-03");
    expect(
      (screen.getByLabelText("Contenu de la version anglaise") as HTMLTextAreaElement).value,
    ).toBe("<p>Hello</p>");
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0]).toMatchObject({
      groupId: "g-9",
      versions: [
        { locale: "fr", id: "row-fr", title: "Guide du visa" },
        {
          locale: "en",
          title: "Visa guide",
          description: "All you need.",
          labels: ["Schengen", " Guide"],
          date: "2026-12-03",
          content: "<p>Hello</p>",
        },
      ],
    });
  });

  it("from the tab of a missing language, translates the other version into it", async () => {
    const user = userEvent.setup();
    const translate = translated({ title: "Guide du visa", content: "<p>Bonjour</p>" });
    const online: EditorPost = {
      groupId: "g-7",
      site: "vipvisa",
      source: "n8n",
      versions: {
        en: {
          ...french.versions.fr!,
          id: "row-en",
          locale: "en",
          published: true,
          title: "Visa guide",
          content: "<p>Hello</p>",
        },
      },
    };
    render(<BlogEditor post={online} save={echoSave("g-7")} translate={translate} />);

    // An n8n post opens on its English version: the button already goes into French.
    expect(
      screen.getByRole("button", { name: "Traduire la version anglaise en français" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("tab", { name: "Français · à créer" }));
    expect(screen.getByText("Pas encore de version française.")).toBeTruthy();
    expect(
      screen.getByText(
        "« Traduire » la crée à partir de la version anglaise et l’enregistre en brouillon.",
      ),
    ).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Traduire la version anglaise en français" }),
    );

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Traduction enregistrée en brouillon : relisez-la.",
      ),
    );
    expect(translate).toHaveBeenCalledWith(
      expect.objectContaining({ from: "en", to: "fr", title: "Visa guide" }),
    );
    expect(
      screen.getByRole("tab", { name: "Français · Brouillon" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("Guide du visa");
    // The online version is untouched.
    expect(screen.getByRole("tab", { name: "Anglais · En ligne" })).toBeTruthy();
  });

  it("asks in a window before replacing a version; an online one changes only after Publier", async () => {
    const user = userEvent.setup();
    const translate = translated();
    const save = echoSave("g-9", ["en"]);
    const both: EditorPost = {
      ...french,
      versions: {
        ...french.versions,
        en: {
          ...french.versions.fr!,
          id: "row-en",
          locale: "en",
          published: true,
          title: "Old title",
          content: "<p>Old</p>",
        },
      },
    };
    render(<BlogEditor post={both} save={save} translate={translate} />);

    const button = () =>
      screen.getByRole("button", { name: "Traduire la version française en anglais" });
    await user.click(button());
    expect(within(dialog()).getByText("Remplacer la version anglaise ?")).toBeTruthy();
    expect(
      within(dialog()).getByText(/Le site garde l’ancien texte jusqu’à « Publier… »\.$/),
    ).toBeTruthy();
    await user.click(within(dialog()).getByRole("button", { name: "Annuler" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(translate).not.toHaveBeenCalled();

    await user.click(button());
    await user.click(within(dialog()).getByRole("button", { name: "Traduire et remplacer" }));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Traduction enregistrée : le site l’affichera après « Publier… ».",
      ),
    );
    expect(translate).toHaveBeenCalledTimes(1);
    expect(
      screen
        .getByRole("tab", { name: "Anglais · En ligne · modifié" })
        .getAttribute("aria-selected"),
    ).toBe("true");
    expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("Visa guide");
    // The text editor starts afresh with the new content.
    expect(
      (screen.getByLabelText("Contenu de la version anglaise") as HTMLTextAreaElement).value,
    ).toBe("<p>Hello</p>");
    expect(save.mock.calls[0]![0]).toMatchObject({
      versions: [{ locale: "fr" }, { locale: "en", id: "row-en", title: "Visa guide" }],
    });
  });

  it("says which fields to check when the AI was unsure or lost an image", async () => {
    const user = userEvent.setup();
    const translate = translated({
      title: "Visa Schengen",
      description: "",
      labels: [],
      missingImages: 1,
      unsure: ["title", "labels"],
    });
    render(<BlogEditor post={french} save={echoSave("g-9")} translate={translate} />);
    await user.click(
      screen.getByRole("button", { name: "Traduire la version française en anglais" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Traduction enregistrée en brouillon : relisez-la. À vérifier : le titre, les étiquettes (peut-être pas dans la bonne langue) ; 1 image(s) n’ont pas suivi, ajoutez-les.",
      ),
    );
  });

  it("keeps what is typed while the AI translates, and saves it with the translation", async () => {
    const user = userEvent.setup();
    let finish = () => {};
    const translate = vi.fn<Translate>(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ ok: true, fields: answer });
        }),
    );
    const save = echoSave("g-9");
    render(<BlogEditor post={french} save={save} translate={translate} />);

    await user.click(
      screen.getByRole("button", { name: "Traduire la version française en anglais" }),
    );
    expect(screen.getByRole("status").textContent).toBe(
      "Traduction en cours… (jusqu’à une minute)",
    );
    expect(
      (screen.getByRole("button", { name: "Traduction en cours" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Enregistrer" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await user.type(screen.getByLabelText("Titre"), " 2027");
    await act(async () => finish());

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![0]).toMatchObject({
      versions: [
        { locale: "fr", title: "Guide du visa 2027" },
        { locale: "en", title: "Visa guide" },
      ],
    });
  });

  it("shows why a translation failed, and changes and saves nothing", async () => {
    const user = userEvent.setup();
    const failing = vi.fn<Translate>(async () => ({
      ok: false,
      error: "Le service de traduction refuse la clé du studio.",
    }));
    const save = echoSave("g-9");
    render(<BlogEditor post={french} save={save} translate={failing} />);
    await user.click(
      screen.getByRole("button", { name: "Traduire la version française en anglais" }),
    );

    expect(
      await screen.findByText("Le service de traduction refuse la clé du studio."),
    ).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Anglais · à créer" })).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  it("waits for a title, and is not shown when translation is not set up", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <BlogEditor
        post={{ site: "vipvisa", versions: {} }}
        save={okSave()}
        translate={translated()}
      />,
    );
    const waiting = screen.getByRole("button", {
      name: "Traduire",
      description: "Écrivez d’abord un titre pour pouvoir traduire.",
    });
    expect((waiting as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByLabelText("Titre"), "Guide");
    expect(
      (
        screen.getByRole("button", {
          name: "Traduire la version française en anglais",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    unmount();

    render(<BlogEditor post={french} save={okSave()} />);
    expect(screen.queryByRole("button", { name: /Tradu/ })).toBeNull();
  });

  it("a missing version can also be written by hand, from its tab", async () => {
    const user = userEvent.setup();
    render(<BlogEditor post={french} save={okSave()} />);
    await user.click(screen.getByRole("tab", { name: "Anglais · à créer" }));
    expect(screen.getByText("Pas encore de version anglaise.")).toBeTruthy();
    expect(screen.queryByText(/« Traduire »/)).toBeNull(); // translation not set up
    await user.click(screen.getByRole("button", { name: "Écrire la version anglaise vous-même" }));
    expect(
      screen.getByRole("tab", { name: "Anglais · Nouveau" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("");
  });
});

describe("BlogEditor: the canvas (D3)", () => {
  const COVER = "/blog-media/vipvisa/6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11.webp";
  const post: EditorPost = {
    groupId: "g-9",
    site: "vipvisa",
    source: "studio",
    coverImage: COVER,
    versions: {
      fr: {
        id: "row-fr",
        updatedAt: "2026-12-03T09:00:00.000Z",
        locale: "fr",
        published: false,
        hasPending: false,
        title: "Le visa Schengen",
        description: "Tout ce qu’il faut savoir avant de déposer son dossier.",
        labels: ["Schengen", "Guide"],
        date: "2026-12-03",
        content: `<p>${"mot ".repeat(250)}</p>`,
      },
    },
  };
  const hero = () => document.querySelector<HTMLElement>(".post-hero")!;

  it("shows the cover as the post's header: labels, title, date and reading time on the photo", async () => {
    const user = userEvent.setup();
    render(<BlogEditor post={post} save={okSave()} />);

    expect(hero().hasAttribute("data-cover")).toBe(true);
    expect(within(hero()).getByAltText("Couverture actuelle").getAttribute("src")).toBe(COVER);
    const labels = within(hero()).getByRole("list", { name: "Étiquettes de l’article" });
    expect(
      within(labels)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Schengen", "Guide"]);
    expect(within(hero()).getByText("3 déc. 2026 · 2 min de lecture")).toBeTruthy();
    // The title is typed on the cover, on one line.
    const title = within(hero()).getByLabelText("Titre") as HTMLTextAreaElement;
    expect(title.value).toBe("Le visa Schengen");
    await user.type(title, " :{Enter} le guide");
    expect(title.value).toBe("Le visa Schengen : le guide");
    await user.clear(title);
    await user.paste("Deux\nlignes");
    expect(title.value).toBe("Deux lignes");
    // The labels and the date come from the settings.
    await user.type(screen.getByLabelText("Étiquettes"), ", Visa");
    expect(within(labels).getAllByRole("listitem")).toHaveLength(3);
    expect(
      within(hero()).getByRole("button", { name: "Changer la photo de couverture" }),
    ).toBeTruthy();
    expect(within(hero()).getByRole("button", { name: "Retirer la couverture" })).toBeTruthy();
  });

  it("without a cover, the header stays on the page and offers to add a photo", async () => {
    const user = userEvent.setup();
    render(<BlogEditor post={{ ...post, coverImage: null }} save={okSave()} />);
    expect(hero().hasAttribute("data-cover")).toBe(false);
    expect(within(hero()).queryByRole("img")).toBeNull();
    const pick = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    await user.click(
      within(hero()).getByRole("button", { name: "Ajouter une photo de couverture" }),
    );
    expect(pick.mock.contexts[0]).toBe(document.querySelector('[data-testid="cover-file"]'));
  });

  it("shows the description as the lead paragraph; it is edited in the settings", async () => {
    const user = userEvent.setup();
    render(<BlogEditor post={post} save={okSave()} />);
    const lead = () => document.querySelector<HTMLElement>(".post-lead")!;
    expect(lead().textContent).toBe("Tout ce qu’il faut savoir avant de déposer son dossier.");

    const description = screen.getByLabelText("Description Google");
    await user.clear(description);
    expect(lead().textContent).toBe("La description (réglages) s’affiche ici, en introduction.");
    expect(screen.getByText(/^0 caractères · 120 à 160 conseillés/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Modifier la description" }));
    expect(document.activeElement).toBe(description);
    await user.type(description, "Un résumé.");
    expect(lead().textContent).toBe("Un résumé.");
  });

  it("puts the site, the date, the Google description and the labels in a settings panel", () => {
    render(<BlogEditor post={post} save={okSave()} />);
    const panel = screen.getByRole("complementary", { name: "Réglages" });
    expect(within(panel).getByText("VIP Visa · Studio")).toBeTruthy();
    for (const label of ["Date affichée", "Description Google", "Étiquettes"]) {
      expect(within(panel).getByLabelText(label)).toBeTruthy();
    }
    expect((within(panel).getByLabelText("Date affichée") as HTMLInputElement).value).toBe(
      "2026-12-03",
    );
    // A new post chooses its site there.
    cleanup();
    render(<BlogEditor post={{ site: "vipvisa", versions: {} }} save={okSave()} />);
    const fresh = screen.getByRole("complementary", { name: "Réglages" });
    expect(within(fresh).getByLabelText("Site")).toBeTruthy();
  });

  it("shows the post at a computer's width or a phone's", async () => {
    const user = userEvent.setup();
    render(<BlogEditor post={post} save={okSave()} />);
    const view = screen.getByRole("group", { name: "Affichage" });
    const computer = within(view).getByRole("button", { name: "Ordinateur" });
    const phone = within(view).getByRole("button", { name: "Téléphone" });
    const frame = () => document.querySelector(".device-frame")!.getAttribute("data-device");
    expect([computer.getAttribute("aria-pressed"), frame()]).toEqual(["true", "computer"]);
    await user.click(phone);
    expect([phone.getAttribute("aria-pressed"), frame()]).toEqual(["true", "phone"]);
    expect(computer.getAttribute("aria-pressed")).toBe("false");
    // The width stays when the language changes.
    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    await user.click(screen.getByRole("button", { name: "Écrire la version anglaise vous-même" }));
    expect(frame()).toBe("phone");
  });
});

describe("BlogEditor: starting templates (D4)", () => {
  type Props = Parameters<typeof BlogEditor>[0];
  type Translate = NonNullable<Props["translate"]>;
  const guide = findBlogTemplate("guide-visa")!;
  const start = (props: Partial<Props> = {}) =>
    render(
      <BlogEditor
        post={{ site: guide.site, versions: {} }}
        template={guide}
        save={okSave()}
        {...props}
      />,
    );
  const content = (locale: BlogLocale) =>
    screen.getByLabelText(
      `Contenu de la ${locale === "fr" ? "version française" : "version anglaise"}`,
    ) as HTMLTextAreaElement;
  const tabs = () => screen.getAllByRole("tab").map((tab) => tab.textContent);
  const placeholder = (label: string) => screen.getByLabelText(label).getAttribute("placeholder");
  /** Answers with a row for each version sent. */
  const echoSave = () =>
    vi.fn<Save>(async (draft) => ({
      ok: true,
      groupId: "g-t",
      versions: (draft as { versions: { locale: BlogLocale }[] }).versions.map((version) => ({
        locale: version.locale,
        id: `row-${version.locale}`,
        updatedAt: "2026-12-08T10:00:00.000Z",
        pending: false,
      })),
    }));
  const sentLocales = (save: ReturnType<typeof echoSave>, call = 0) =>
    (save.mock.calls[call]![0] as { versions: { locale: BlogLocale }[] }).versions.map(
      (version) => version.locale,
    );

  it("each template is made for its own site", () => {
    expect(BLOG_TEMPLATES.map((template) => [template.id, template.site])).toEqual([
      ["guide-visa", "vipvisa"],
      ["recit-de-voyage", "goexperience"],
      ["evenement", "vipdestinations"],
    ]);
  });

  it("starts both versions from the template, each with its own grey examples", async () => {
    const user = userEvent.setup();
    start();
    expect(tabs()).toEqual(["Français · Nouveau", "Anglais · Nouveau"]);
    expect((screen.getByLabelText("Site") as HTMLSelectElement).value).toBe("vipvisa");
    expect(content("fr").value).toBe(guide.versions.fr.content);
    expect(placeholder("Titre")).toBe(guide.versions.fr.hints.title);
    expect(placeholder("Description Google")).toBe(guide.versions.fr.hints.description);
    expect(placeholder("Étiquettes")).toBe(guide.versions.fr.hints.labels);
    // The lead shows the description's example until the description is written.
    const lead = () => screen.queryByText(guide.versions.fr.hints.description, { selector: "p" });
    expect(lead()?.className).toContain("post-lead-empty");
    await user.type(screen.getByLabelText("Description Google"), "Le guide du visa.");
    expect(lead()).toBeNull();
    expect(screen.getByText("Le guide du visa.", { selector: ".post-lead" })).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    expect(content("en").value).toBe(guide.versions.en.content);
    expect(placeholder("Titre")).toBe(guide.versions.en.hints.title);
    expect(placeholder("Étiquettes")).toBe(guide.versions.en.hints.labels);
  });

  it("saves the version written in; the template's other version waits", async () => {
    const user = userEvent.setup();
    const save = echoSave();
    start({ save });
    await user.type(screen.getByLabelText("Titre"), "Visa Schengen : le guide");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Brouillon enregistré. La version anglaise du modèle sera enregistrée dès que vous y écrirez, ou que vous la traduirez.",
      ),
    );
    expect(sentLocales(save)).toEqual(["fr"]);
    // The hints go to the server: the draft keeps them until it is published.
    expect(save.mock.calls[0]![0]).toMatchObject({
      site: "vipvisa",
      versions: [{ title: "Visa Schengen : le guide", content: guide.versions.fr.content }],
    });
    expect(tabs()).toEqual(["Français · Brouillon", "Anglais · Nouveau"]);

    // Once something is written in it, the English version is saved too.
    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    await user.type(screen.getByLabelText("Titre"), "Schengen visa: the guide");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(sentLocales(save, 1)).toEqual(["fr", "en"]);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Brouillon enregistré."),
    );
  });

  it("sends both versions when nothing is written yet: saving says what is missing", async () => {
    const user = userEvent.setup();
    const save = echoSave();
    start({ save });
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(save).not.toHaveBeenCalled();
    expect(tabs()).toEqual(["Français · Nouveau(à corriger)", "Anglais · Nouveau(à corriger)"]);
  });

  it("offers the written versions only to « Publier… »", async () => {
    const user = userEvent.setup();
    const action = () =>
      vi.fn<(input: unknown) => Promise<BlogEditorResult>>(async () => ({
        ok: true,
        post: null,
      }));
    const actions = {
      publish: action(),
      unpublish: action(),
      discard: action(),
      deleteVersion: action(),
      deletePost: action(),
    } satisfies BlogEditorActions;
    start({ actions, leave: vi.fn() });
    await user.type(screen.getByLabelText("Titre"), "Visa Schengen : le guide");
    await user.click(screen.getByRole("button", { name: "Publier…" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(1);
    expect(within(dialog).getByText("La version française")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Publier" }));
    await waitFor(() => expect(actions.publish).toHaveBeenCalledTimes(1));
    expect(actions.publish.mock.calls[0]![0]).toMatchObject({
      locales: ["fr"],
      draft: { versions: [{ locale: "fr" }] },
    });
  });

  /** The post once its French version is saved (or online), as the server sends it back. */
  const savedPost = (published = false): EditorPost => ({
    groupId: "g-t",
    site: "vipvisa",
    source: "studio",
    coverImage: null,
    versions: {
      fr: {
        id: "row-fr",
        updatedAt: "2026-12-08T10:00:00.000Z",
        locale: "fr",
        published,
        hasPending: false,
        title: "Visa Schengen : le guide",
        description: "",
        labels: [],
        date: "2026-12-01",
        content: guide.versions.fr.content,
      },
    },
  });

  it("keeps the template in the post's address once saved", async () => {
    const user = userEvent.setup();
    const replace = vi.spyOn(window.history, "replaceState");
    start({ save: echoSave() });
    await user.type(screen.getByLabelText("Titre"), "Visa Schengen : le guide");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(null, "", "/blogs/g-t?modele=guide-visa"),
    );
    replace.mockRestore();
  });

  it("gives back the version nobody wrote in when the saved post is opened again", async () => {
    const user = userEvent.setup();
    const save = echoSave();
    render(<BlogEditor post={savedPost()} template={guide} save={save} />);
    expect(tabs()).toEqual(["Français · Brouillon", "Anglais · Nouveau"]);
    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    expect(content("en").value).toBe(guide.versions.en.content);
    expect(placeholder("Titre")).toBe(guide.versions.en.hints.title);
    expect((screen.getByLabelText("Date affichée") as HTMLInputElement).value).toBe("2026-12-01");

    // It still waits: saving sends the French version only.
    await user.click(screen.getByRole("tab", { name: /Français/ }));
    await user.type(screen.getByLabelText("Titre"), " complet");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(sentLocales(save)).toEqual(["fr"]);
  });

  it("keeps the version nobody wrote in after « Publier… »", async () => {
    const user = userEvent.setup();
    const done = vi.fn<(input: unknown) => Promise<BlogEditorResult>>(async () => ({
      ok: true,
      post: savedPost(true),
    }));
    const actions = {
      publish: done,
      unpublish: done,
      discard: done,
      deleteVersion: done,
      deletePost: done,
    } satisfies BlogEditorActions;
    render(<BlogEditor post={savedPost()} template={guide} save={echoSave()} actions={actions} />);
    await user.click(screen.getByRole("button", { name: "Publier…" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Publier" }));
    await waitFor(() => expect(tabs()).toEqual(["Français · En ligne", "Anglais · Nouveau"]));
    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    expect(content("en").value).toBe(guide.versions.en.content);
  });

  it("translates into the untouched version without asking; once written in, it asks", async () => {
    const user = userEvent.setup();
    const translate = vi.fn<Translate>(async () => ({
      ok: true,
      fields: {
        title: "Schengen visa: the guide",
        description: "",
        labels: [],
        content: "<p>Hello</p>",
        missingImages: 0,
        missingBlocks: 0,
        unsure: [],
      },
    }));
    const save = echoSave();
    start({ save, translate });
    await user.type(screen.getByLabelText("Titre"), "Visa Schengen : le guide");
    await user.click(
      screen.getByRole("button", { name: /Traduire la version française en anglais/ }),
    );

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sentLocales(save)).toEqual(["fr", "en"]);
    expect(content("en").value).toBe("<p>Hello</p>");

    // A template version written in is asked about first.
    cleanup();
    start({ translate });
    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    await user.type(content("en"), " My intro.");
    await user.click(screen.getByRole("tab", { name: /Français/ }));
    await user.type(screen.getByLabelText("Titre"), "Visa Schengen : le guide");
    await user.click(
      screen.getByRole("button", { name: /Traduire la version française en anglais/ }),
    );
    expect(
      within(screen.getByRole("dialog")).getByRole("heading", {
        name: "Remplacer la version anglaise ?",
      }),
    ).toBeTruthy();
  });
});
