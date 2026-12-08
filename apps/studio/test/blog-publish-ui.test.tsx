// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BlogEditor } from "../components/blog/blog-editor";
import type { SaveBlogResult } from "../lib/blog/draft";
import type {
  BlogEditorActions,
  BlogEditorResult,
  EditorPost,
  EditorVersion,
} from "../lib/blog/editor-view";

// Tiptap needs a real browser layout; a text box stands in for it here.
vi.mock("../components/blog/rich-text-editor", () => ({
  RichTextEditor: (props: { value: string; onChange: (html: string) => void; label: string }) => (
    <textarea
      aria-label={props.label}
      defaultValue={props.value}
      onChange={(event) => props.onChange(event.target.value)}
    />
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

type Action = (input: unknown) => Promise<BlogEditorResult>;
type Save = (draft: unknown) => Promise<SaveBlogResult>;

const version = (locale: "fr" | "en", change: Partial<EditorVersion> = {}): EditorVersion => ({
  id: `row-${locale}`,
  updatedAt: "2026-12-03T09:00:00.000Z",
  locale,
  published: false,
  hasPending: false,
  title: locale === "fr" ? "Guide du visa" : "Visa guide",
  description: "Tout savoir.",
  labels: [],
  date: "2026-12-03",
  content: "<p>Texte.</p>",
  ...change,
});

const post = (versions: EditorPost["versions"]): EditorPost => ({
  groupId: "g-1",
  site: "vipvisa",
  source: "studio",
  versions,
  coverImage: null,
});

/** Every action answers `answer` (each test checks the one it uses). */
function mockActions(answer: BlogEditorResult = { ok: true, post: null }) {
  const action = () => vi.fn<Action>(async () => answer);
  return {
    publish: action(),
    unpublish: action(),
    discard: action(),
    deleteVersion: action(),
    deletePost: action(),
  } satisfies BlogEditorActions;
}

const noSave = () => vi.fn<Save>();
const dialog = () => screen.getByRole("dialog");

describe("BlogEditor: Publier", () => {
  it("publishes the open version as loaded, then shows the post as it now is", async () => {
    const user = userEvent.setup();
    const online = post({ fr: version("fr", { published: true, updatedAt: "2026-12-03T10:00Z" }) });
    const actions = mockActions({ ok: true, post: online });
    const save = noSave();
    render(<BlogEditor post={post({ fr: version("fr") })} save={save} actions={actions} />);

    await user.click(screen.getByRole("button", { name: "Publier…" }));
    const box = within(dialog()).getByRole("checkbox", { name: /La version française/ });
    expect((box as HTMLInputElement).checked).toBe(true);
    await user.click(within(dialog()).getByRole("button", { name: "Publier" }));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Publié sur VIP Visa : la version française.",
      ),
    );
    // Nothing to save: the versions go as the editor loaded them.
    expect(save).not.toHaveBeenCalled();
    expect(actions.publish).toHaveBeenCalledWith({
      groupId: "g-1",
      versions: [{ locale: "fr", id: "row-fr", updatedAt: "2026-12-03T09:00:00.000Z" }],
      locales: ["fr"],
      uploads: [],
    });
    expect(screen.getByRole("tab", { name: "Français · En ligne" })).toBeTruthy();
    expect(screen.getByText("En ligne sur VIP Visa.")).toBeTruthy();
    // Nothing left to publish.
    expect((screen.getByRole("button", { name: "Publier…" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("sends unsaved changes with the chosen versions, and shows what is missing", async () => {
    const user = userEvent.setup();
    const actions = mockActions({
      ok: false,
      errors: { versions: { en: { content: "Ajoutez le texte de l’article avant de publier." } } },
    });
    render(
      <BlogEditor
        post={post({ fr: version("fr"), en: version("en", { content: "" }) })}
        save={noSave()}
        actions={actions}
      />,
    );

    await user.type(screen.getByLabelText("Titre"), " 2027");
    await user.click(screen.getByRole("button", { name: "Publier…" }));
    await user.click(within(dialog()).getByRole("checkbox", { name: /La version anglaise/ }));
    await user.click(within(dialog()).getByRole("button", { name: "Publier" }));

    await waitFor(() => expect(actions.publish).toHaveBeenCalledTimes(1));
    expect(actions.publish.mock.calls[0]![0]).toMatchObject({
      locales: ["fr", "en"],
      draft: {
        groupId: "g-1",
        versions: [{ locale: "fr", title: "Guide du visa 2027" }, { locale: "en" }],
      },
    });
    // The English tab opens on its problem; the changes are still there, unsaved.
    await waitFor(() =>
      expect(screen.getByText("Ajoutez le texte de l’article avant de publier.")).toBeTruthy(),
    );
    expect(screen.getByRole("tab", { name: /Anglais/ }).getAttribute("aria-selected")).toBe("true");
    await user.click(screen.getByRole("tab", { name: /Français/ }));
    expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("Guide du visa 2027");
  });

  it("offers an online version only once it has changes", async () => {
    const user = userEvent.setup();
    render(
      <BlogEditor
        post={post({ fr: version("fr", { published: true }), en: version("en") })}
        save={noSave()}
        actions={mockActions()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Publier…" }));
    const fr = within(dialog()).getByRole("checkbox", { name: /La version française/ });
    const en = within(dialog()).getByRole("checkbox", { name: /La version anglaise/ });
    expect((fr as HTMLInputElement).disabled).toBe(true);
    expect(within(dialog()).getByText("Déjà en ligne, sans modification")).toBeTruthy();
    // The open tab (French) is online as it is: the English draft is ticked instead.
    expect((en as HTMLInputElement).checked).toBe(true);
  });
});

describe("BlogEditor: an online version", () => {
  const online = () =>
    post({ fr: version("fr", { published: true, hasPending: true, title: "Nouveau titre" }) });

  it("says its saved changes are not on the site yet, and can drop them", async () => {
    const user = userEvent.setup();
    const live = post({ fr: version("fr", { published: true }) });
    const actions = mockActions({ ok: true, post: live });
    render(<BlogEditor post={online()} save={noSave()} actions={actions} />);

    expect(screen.getByRole("tab", { name: "Français · En ligne · modifié" })).toBeTruthy();
    expect(
      screen.getByText(/Vos modifications n’y sont pas encore visibles/).textContent,
    ).toContain("« Publier… » les met en ligne.");

    await user.click(screen.getByRole("button", { name: "Annuler les modifications" }));
    expect(dialog().textContent).toContain("Elle reprend le texte affiché sur le site");
    await user.click(within(dialog()).getByRole("button", { name: "Garder les modifications" }));
    expect(actions.discard).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Annuler les modifications" }));
    await user.click(
      within(dialog()).getByRole("button", { name: "Revenir à la version en ligne" }),
    );
    await waitFor(() =>
      expect((screen.getByLabelText("Titre") as HTMLInputElement).value).toBe("Guide du visa"),
    );
    expect(actions.discard).toHaveBeenCalledWith({
      groupId: "g-1",
      version: { locale: "fr", id: "row-fr", updatedAt: "2026-12-03T09:00:00.000Z" },
      uploads: [],
    });
    expect(screen.getByRole("tab", { name: "Français · En ligne" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Annuler les modifications" })).toBeNull();
  });

  it("is unpublished after a confirmation that warns about unsaved changes", async () => {
    const user = userEvent.setup();
    const draft = post({ fr: version("fr", { title: "Nouveau titre" }) });
    const actions = mockActions({ ok: true, post: draft });
    render(<BlogEditor post={online()} save={noSave()} actions={actions} />);

    await user.type(screen.getByLabelText("Description Google"), " Encore.");
    await user.click(screen.getByRole("button", { name: "Dépublier" }));
    expect(dialog().textContent).toContain("Les modifications non enregistrées seront perdues.");
    await user.click(within(dialog()).getByRole("button", { name: "Dépublier" }));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "La version française n’est plus en ligne : c’est de nouveau un brouillon.",
      ),
    );
    expect(actions.unpublish).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("tab", { name: "Français · Brouillon" })).toBeTruthy();
  });

  it("keeps the post from being deleted", () => {
    render(<BlogEditor post={online()} save={noSave()} actions={mockActions()} />);
    const remove = screen.getByRole("button", { name: "Supprimer l’article" });
    expect((remove as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/dépubliez d’abord ses versions en ligne/)).toBeTruthy();
  });
});

describe("BlogEditor: deleting", () => {
  it("deletes a draft post after a confirmation, then goes back to the list", async () => {
    const user = userEvent.setup();
    const actions = mockActions({ ok: true, post: null });
    const leave = vi.fn();
    render(
      <BlogEditor
        post={post({ fr: version("fr") })}
        save={noSave()}
        actions={actions}
        leave={leave}
      />,
    );

    expect(screen.queryByRole("button", { name: "Supprimer cette version" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Supprimer l’article" }));
    expect(dialog().textContent).toContain("Supprimer « Guide du visa » ?");
    await user.click(within(dialog()).getByRole("button", { name: "Supprimer l’article" }));

    await waitFor(() => expect(leave).toHaveBeenCalledWith("/blogs"));
    expect(actions.deletePost).toHaveBeenCalledWith({ groupId: "g-1", uploads: [] });
  });

  it("deletes one draft version and keeps the other", async () => {
    const user = userEvent.setup();
    const actions = mockActions({ ok: true, post: post({ fr: version("fr") }) });
    render(
      <BlogEditor
        post={post({ fr: version("fr"), en: version("en") })}
        save={noSave()}
        actions={actions}
      />,
    );

    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    await user.click(screen.getByRole("button", { name: "Supprimer cette version" }));
    await user.click(within(dialog()).getByRole("button", { name: "Supprimer" }));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("La version anglaise est supprimée."),
    );
    expect(actions.deleteVersion).toHaveBeenCalledWith({
      groupId: "g-1",
      version: { locale: "en", id: "row-en", updatedAt: "2026-12-03T09:00:00.000Z" },
      uploads: [],
    });
    expect(
      screen.getByRole("tab", { name: "Français · Brouillon" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.getByRole("tab", { name: "Anglais · à créer" })).toBeTruthy();
  });

  it("drops a version not saved yet without asking the server", async () => {
    const user = userEvent.setup();
    const actions = mockActions();
    render(<BlogEditor post={post({ fr: version("fr") })} save={noSave()} actions={actions} />);

    await user.click(screen.getByRole("tab", { name: /Anglais/ }));
    await user.click(screen.getByRole("button", { name: "Écrire la version anglaise vous-même" }));
    await user.click(screen.getByRole("button", { name: "Supprimer cette version" }));
    await user.click(within(dialog()).getByRole("button", { name: "Supprimer" }));

    expect(actions.deleteVersion).not.toHaveBeenCalled();
    expect(screen.getByRole("tab", { name: "Anglais · à créer" })).toBeTruthy();
  });
});

describe("BlogEditor: Aperçu", () => {
  it("opens the saved version's preview, and waits for unsaved changes to be saved", async () => {
    const user = userEvent.setup();
    render(
      <BlogEditor post={post({ fr: version("fr") })} save={noSave()} actions={mockActions()} />,
    );

    const link = screen.getByRole("link", { name: "Aperçu" });
    expect(link.getAttribute("href")).toBe("/blogs/g-1/apercu/fr");
    expect(link.getAttribute("target")).toBe("_blank");

    await user.type(screen.getByLabelText("Titre"), "!");
    expect(screen.queryByRole("link", { name: "Aperçu" })).toBeNull();
    expect((screen.getByRole("button", { name: "Aperçu" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
