"use client";

import { BLOG_SITE_NAMES, BLOG_SITES } from "@vipgroup/shared";
import type { BlogLocale, BlogSite } from "@vipgroup/shared";
import { useEffect, useRef, useState, useTransition, type DragEvent, type ReactNode } from "react";
import {
  checkBlogDraft,
  versionName,
  type BlogDraftErrors,
  type BlogField,
  type SaveBlogResult,
  type SavedBlogVersion,
} from "../../lib/blog/draft";
import { BLOG_SOURCE_LABELS } from "../../lib/blog/filter";
import { BLOG_IMAGE_TYPES, hasStudioImage } from "../../lib/blog/images";
import type {
  BlogEditorActions,
  BlogEditorResult,
  EditorPost,
  EditorVersion,
} from "../../lib/blog/editor-view";
import { estimateReadTime, heroMeta, labelList } from "../../lib/blog/post-meta";
import type { BlogTemplate, TemplateVersion } from "../../lib/blog/templates";
import type { TranslateActionResult, TranslateField } from "../../lib/blog/translate";
import { Breadcrumb } from "../ui/breadcrumb";
import { buttonClass, inputClass } from "../ui/button";
import { Modal } from "../ui/modal";
import { DeviceFrame, DeviceSwitch, type Device } from "./device-view";
import { PostHero } from "./post-hero";
import { RichTextEditor } from "./rich-text-editor";
import {
  TranslateButton,
  translationDirection,
  type TranslationDirection,
} from "./translate-button";
import { uploadImageRequest, type UploadImage } from "./upload-image";

export type { EditorPost, EditorVersion } from "../../lib/blog/editor-view";

interface FormVersion extends Omit<EditorVersion, "labels"> {
  /** As typed: "Schengen, Guide". */
  labels: string;
  /** Bumped when the content is replaced (a translation): the text editor starts afresh. */
  revision: number;
  /** Changed here since it was loaded or saved. */
  edited: boolean;
  /** The starting template it was made from (D4): its grey hints, and its text as it came. */
  template?: TemplateVersion;
}

/** A question asked before an action that cannot be undone. */
interface Confirmation {
  title: string;
  text: string;
  /** The button that goes ahead. */
  action: string;
  /** The button that goes back. */
  back?: string;
  run: () => void;
}

type Versions = Partial<Record<BlogLocale, FormVersion>>;

const LOCALES: BlogLocale[] = ["fr", "en"];
const LOCALE_NAMES: Record<BlogLocale, string> = { fr: "Français", en: "Anglais" };
/** "Pas encore de version anglaise." */
const VERSION_WORDS: Record<BlogLocale, string> = {
  fr: "version française",
  en: "version anglaise",
};

const FIELD_NAMES: Record<TranslateField, string> = {
  title: "le titre",
  description: "la description",
  labels: "les étiquettes",
  content: "le texte",
};

/**
 * What to tell the team once a translation is saved (`online`: into an online version, so as
 * changes the site shows after "Publier…"), and what to check, if anything.
 */
function translationNotice(
  online: boolean,
  missingImages: number,
  missingBlocks: number,
  unsure: TranslateField[],
): string {
  const checks = [
    ...(unsure.length
      ? [
          `${unsure.map((field) => FIELD_NAMES[field]).join(", ")} (peut-être pas dans la bonne langue)`,
        ]
      : []),
    ...(missingImages > 0 ? [`${missingImages} image(s) n’ont pas suivi, ajoutez-les`] : []),
    ...(missingBlocks > 0
      ? [`${missingBlocks} bloc(s) de mise en page n’ont pas suivi, refaites-les`]
      : []),
  ];
  const saved = online
    ? "Traduction enregistrée : le site l’affichera après « Publier… »."
    : "Traduction enregistrée en brouillon : relisez-la.";
  return checks.length ? `${saved} À vérifier : ${checks.join(" ; ")}.` : saved;
}

/** A version that holds something a replacement would lose. */
const hasText = (version: FormVersion) =>
  Boolean(
    version.title.trim() ||
    version.description.trim() ||
    version.labels.trim() ||
    /<img\b/i.test(version.content) ||
    version.content.replace(/<[^>]*>/g, "").trim(),
  );

/** Today in the PC's time zone, YYYY-MM-DD. */
const today = () => new Date().toLocaleDateString("sv-SE");

const emptyVersion = (locale: BlogLocale, date: string): FormVersion => ({
  locale,
  published: false,
  hasPending: false,
  edited: false,
  title: "",
  description: "",
  labels: "",
  date,
  content: "",
  revision: 0,
});

/**
 * The versions to edit: the post's; a new post starts with its French version. With a template
 * (D4), every version the post does not have yet starts from it: both for a new post, the one
 * nobody wrote in yet when the post is reloaded or comes back from the server.
 */
function initialVersions(
  post: EditorPost,
  template?: BlogTemplate,
): Partial<Record<BlogLocale, FormVersion>> {
  const versions: Partial<Record<BlogLocale, FormVersion>> = {};
  for (const locale of LOCALES) {
    const version = post.versions[locale];
    if (version) {
      versions[locale] = {
        ...version,
        labels: version.labels.join(", "),
        revision: 0,
        edited: false,
      };
    }
  }
  if (!template) return versions.fr || versions.en ? versions : { fr: emptyVersion("fr", today()) };
  for (const locale of LOCALES) {
    if (versions[locale]) continue;
    const start = template.versions[locale];
    versions[locale] = {
      ...emptyVersion(locale, versions[other(locale)]?.date ?? today()),
      content: start.content,
      template: start,
    };
  }
  return versions;
}

/** The address of a saved post; it keeps its template (D4), so a reload starts from it again. */
const postAddress = (groupId: string, template?: BlogTemplate) =>
  template ? `/blogs/${groupId}?modele=${template.id}` : `/blogs/${groupId}`;

/**
 * A version still as its template made it: nothing written in it, never saved. Replacing it loses
 * nothing, and it is saved only once something is written in it (or translated into it).
 */
const untouched = (version: FormVersion) =>
  Boolean(
    version.template &&
    !version.id &&
    !version.title.trim() &&
    !version.description.trim() &&
    !version.labels.trim() &&
    version.content === version.template.content,
  );

/**
 * The versions "Enregistrer" and "Publier…" take: all, but a template's untouched version, which
 * waits (when every version is untouched, all go: saving says what is missing).
 */
function toSave(from: Versions): FormVersion[] {
  const present = LOCALES.flatMap((locale) => from[locale] ?? []);
  const written = present.filter((version) => !untouched(version));
  return written.length ? written : present;
}

const other = (locale: BlogLocale): BlogLocale => (locale === "fr" ? "en" : "fr");
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** An online version whose saved or unsaved changes its site does not show yet. */
const hasChanges = (version: FormVersion) => version.hasPending || version.edited;

/** "la version française et la version anglaise". */
const versionNames = (locales: BlogLocale[]) => locales.map(versionName).join(" et ");

/**
 * A post's editor: its versions in tabs, saved together. A draft is saved as it is; an online
 * version keeps what the site shows until "Publier" (its changes are saved apart, `pending`).
 * Each version is edited on a canvas that looks like the post (D3): its cover as a hero with the
 * title typed on it, its lead paragraph and its text, at a computer's or a phone's width; its
 * date, description and labels are in the settings beside it.
 */
export function BlogEditor({
  post,
  template,
  save,
  actions,
  upload = uploadImageRequest,
  translate,
  leave = (href) => window.location.assign(href),
}: {
  post: EditorPost;
  /** The template the post was started from (D4): a version the post does not have starts from it. */
  template?: BlogTemplate;
  save: (draft: unknown) => Promise<SaveBlogResult>;
  /** Publier, Dépublier, Annuler les modifications, Supprimer; absent, those buttons are not shown. */
  actions?: BlogEditorActions;
  /** Sends an image to the post's site bucket (tests replace it). */
  upload?: UploadImage;
  /** AI translation of a version into the other language; absent when not set up. */
  translate?: (input: unknown) => Promise<TranslateActionResult>;
  /** Goes to another page once the post is deleted (tests replace it). */
  leave?: (href: string) => void;
}) {
  const [groupId, setGroupId] = useState(post.groupId);
  const [site, setSite] = useState(post.site);
  const [source, setSource] = useState(post.source);
  const [versions, setVersions] = useState(() => initialVersions(post, template));
  /** Bumped when the post is reloaded from the server: the fields start afresh. */
  const [generation, setGeneration] = useState(0);
  const [acting, startActing] = useTransition();
  const [working, setWorking] = useState<string>();
  const [choosing, setChoosing] = useState<BlogLocale[] | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [tab, setTab] = useState<BlogLocale>(() =>
    initialVersions(post, template).fr ? "fr" : "en",
  );
  const [errors, setErrors] = useState<BlogDraftErrors>({});
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [saving, startSaving] = useTransition();
  const [cover, setCover] = useState(post.coverImage ?? null);
  const [uploading, setUploading] = useState(0);
  const [imageError, setImageError] = useState<string>();
  const [translating, setTranslating] = useState<BlogLocale | null>(null);
  const [translateError, setTranslateError] = useState<string>();
  const [coverSending, setCoverSending] = useState(false);
  const [device, setDevice] = useState<Device>("computer");
  /** Where the text's toolbar shows: the bar at the top. */
  const [toolbarSlot, setToolbarSlot] = useState<HTMLDivElement | null>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  /**
   * The images uploaded since the last save or confirmed action (studio addresses): sent with the
   * next one, so the server deletes those the post does not keep (unused-images.ts).
   */
  const unreported = useRef<string[]>([]);
  const reported = (sent: string[]) => {
    unreported.current = unreported.current.filter((src) => !sent.includes(src));
  };
  // The versions as last rendered: a translation that arrives later builds on them, so what was
  // typed meanwhile is kept.
  const latest = useRef(versions);
  useEffect(() => {
    latest.current = versions;
  });

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const changed = () => {
    setDirty(true);
    setNotice(undefined);
  };

  function update(locale: BlogLocale, change: Partial<FormVersion>) {
    setVersions((previous) => {
      const current = previous[locale];
      if (!current) return previous;
      return { ...previous, [locale]: { ...current, ...change, edited: true } };
    });
    changed();
  }

  /** The cover belongs to every version: changing it changes them all. */
  function coverChanged(src: string | null) {
    setCover(src);
    setVersions((previous) => {
      const next = { ...previous };
      for (const locale of LOCALES) {
        const version = next[locale];
        if (version) next[locale] = { ...version, edited: true };
      }
      return next;
    });
    changed();
  }

  function addVersion(locale: BlogLocale) {
    const other = versions[locale === "fr" ? "en" : "fr"];
    setVersions((previous) => ({
      ...previous,
      [locale]: emptyVersion(locale, other?.date ?? today()),
    }));
    changed();
  }

  const all = LOCALES.map((locale) => versions[locale]).filter((version): version is FormVersion =>
    Boolean(version),
  );

  /** Uploads one image to the post's site; its studio address, or null (the error is shown). */
  async function uploadImage(file: File): Promise<string | null> {
    setUploading((count) => count + 1);
    setImageError(undefined);
    try {
      const result = await upload(site, file);
      if (result.ok) {
        unreported.current.push(result.src);
        return result.src;
      }
      setImageError(result.error);
      return null;
    } finally {
      setUploading((count) => count - 1);
    }
  }

  async function pickCover(file: File | undefined) {
    if (!file) return;
    setCoverSending(true);
    try {
      const src = await uploadImage(file);
      if (src) coverChanged(src);
    } finally {
      setCoverSending(false);
    }
  }

  // Images go to the chosen site's bucket: once there are some, a new post's site is fixed.
  const siteLocked =
    Boolean(cover) || LOCALES.some((locale) => hasStudioImage(versions[locale]?.content ?? ""));

  function showErrors(found: BlogDraftErrors) {
    setErrors(found);
    setNotice(undefined);
    const first = LOCALES.find((locale) => found.versions?.[locale]);
    if (first) setTab(first);
  }

  /**
   * The post as saved: its versions (an online one's changes are kept apart by the server), but a
   * template's untouched one.
   */
  function draftOf(from: Versions) {
    return {
      groupId,
      site,
      versions: toSave(from).map((version) => ({
        id: version.id,
        updatedAt: version.updatedAt,
        locale: version.locale,
        title: version.title,
        description: version.description,
        labels: version.labels.split(","),
        date: version.date,
        content: version.content,
      })),
      coverImage: cover,
      uploads: [...unreported.current],
    };
  }

  /** What "Enregistrer" says once saved (and which template version waits, if any). */
  const savedNotice = (from: Versions) => (saved: SavedBlogVersion[]) => {
    const done = saved.some((version) => version.pending)
      ? "Enregistré. Les modifications d’une version en ligne restent invisibles sur le site jusqu’à « Publier »."
      : saved.some((version) => !from[version.locale]?.published)
        ? "Brouillon enregistré."
        : "Enregistré.";
    const sent = toSave(from);
    const waiting = LOCALES.filter((locale) => {
      const version = from[locale];
      return version && !sent.includes(version);
    });
    return waiting.length
      ? `${done} ${capitalize(versionNames(waiting))} du modèle sera enregistrée dès que vous y écrirez, ou que vous la traduirez.`
      : done;
  };

  /** Saves `from` (the versions on screen, or about to be), then says `noticeFor` the result. */
  function saveVersions(
    from: Versions,
    noticeFor: (saved: SavedBlogVersion[]) => string = savedNotice(from),
  ) {
    const draft = draftOf(from);
    const checked = checkBlogDraft(draft);
    if (!checked.ok) return showErrors(checked.errors);
    startSaving(async () => {
      const result = await save(draft);
      if (!result.ok) return showErrors(result.errors);
      reported(draft.uploads);
      setErrors({});
      setVersions((previous) => {
        const next = { ...previous };
        for (const saved of result.versions) {
          const version = next[saved.locale];
          if (version) {
            next[saved.locale] = {
              ...version,
              id: saved.id,
              updatedAt: saved.updatedAt,
              hasPending: saved.pending,
              edited: false,
            };
          }
        }
        return next;
      });
      if (!groupId) {
        setGroupId(result.groupId);
        // The post now has its own address (no reload: the editor keeps its state).
        window.history.replaceState(null, "", postAddress(result.groupId, template));
      }
      setDirty(false);
      setNotice(noticeFor(result.versions));
    });
  }

  const onSave = () => saveVersions(versions);

  /** The editor as the server now has the post (after Publier, Dépublier…). */
  function reset(next: EditorPost) {
    const fresh = initialVersions(next, template);
    setGroupId(next.groupId);
    setSite(next.site);
    setSource(next.source);
    setVersions(fresh);
    setCover(next.coverImage ?? null);
    setGeneration((value) => value + 1);
    setErrors({});
    setDirty(false);
    setTab((open) => (fresh[open] ? open : fresh.fr ? "fr" : "en"));
    if (!groupId && next.groupId) {
      window.history.replaceState(null, "", postAddress(next.groupId, template));
    }
  }

  /**
   * Runs a server action, given the images uploaded since the last save; the editor then shows the
   * post as it now is, and `done` or the errors.
   */
  function act(label: string, run: (uploads: string[]) => Promise<BlogEditorResult>, done: string) {
    setNotice(undefined);
    setErrors({});
    setWorking(label);
    const uploads = [...unreported.current];
    startActing(async () => {
      try {
        const result = await run(uploads);
        if (result.ok) reported(uploads);
        if (result.ok && result.post === null) return leave("/blogs");
        if (result.post) reset(result.post);
        if (!result.ok) return showErrors(result.errors);
        setNotice(done);
      } finally {
        setWorking(undefined);
      }
    });
  }

  /** What saving or reloading would lose, said in a confirmation. */
  const lossWarning = () => (dirty ? " Les modifications non enregistrées seront perdues." : "");

  const ref = (version: FormVersion) => ({
    locale: version.locale,
    id: version.id!,
    updatedAt: version.updatedAt!,
  });

  /** The versions "Publier…" shows: a template's untouched version waits. */
  const offered = toSave(versions);
  /** Versions "Publier…" can put online: drafts, and online ones with changes. */
  const publishable = offered
    .filter((version) => !version.published || hasChanges(version))
    .map((version) => version.locale);

  function publish(locales: BlogLocale[]) {
    setChoosing(null);
    const saveFirst = dirty || !groupId || offered.some((version) => !version.id);
    const draft = draftOf(versions);
    if (saveFirst) {
      const checked = checkBlogDraft(draft);
      if (!checked.ok) return showErrors(checked.errors);
    }
    act(
      "Publication…",
      (uploads) =>
        actions!.publish(
          saveFirst
            ? { draft, locales }
            : { groupId, versions: offered.map(ref), locales, uploads },
        ),
      `Publié sur ${BLOG_SITE_NAMES[site]} : ${versionNames(locales)}.`,
    );
  }

  function confirmUnpublish(version: FormVersion) {
    setConfirmation({
      title: `Dépublier ${versionName(version.locale)} ?`,
      text:
        `Elle disparaît de ${BLOG_SITE_NAMES[site]} et redevient un brouillon, avec ses modifications. ` +
        "Si vous la publiez à nouveau, elle retrouve la même adresse." +
        lossWarning(),
      action: "Dépublier",
      run: () =>
        act(
          "Dépublication…",
          (uploads) => actions!.unpublish({ groupId, version: ref(version), uploads }),
          `${capitalize(versionName(version.locale))} n’est plus en ligne : c’est de nouveau un brouillon.`,
        ),
    });
  }

  function confirmDiscard(version: FormVersion) {
    setConfirmation({
      title: `Annuler les modifications de ${versionName(version.locale)} ?`,
      text:
        "Elle reprend le texte affiché sur le site ; les modifications faites depuis sa publication sont perdues." +
        lossWarning(),
      action: "Revenir à la version en ligne",
      back: "Garder les modifications",
      run: () =>
        act(
          "Annulation…",
          (uploads) => actions!.discard({ groupId, version: ref(version), uploads }),
          "Modifications annulées : voici la version en ligne.",
        ),
    });
  }

  function confirmDeleteVersion(version: FormVersion) {
    const name = versionName(version.locale);
    setConfirmation({
      title: `Supprimer ${name} ?`,
      text: version.id
        ? `Son texte et ses images sont supprimés définitivement ; ${versionName(other(version.locale))} reste.` +
          lossWarning()
        : "Elle n’a pas encore été enregistrée : son texte est perdu.",
      action: "Supprimer",
      run: () => {
        if (!version.id) {
          setVersions((previous) => {
            const next = { ...previous };
            delete next[version.locale];
            return next;
          });
          setTab(other(version.locale));
          return;
        }
        act(
          "Suppression…",
          (uploads) => actions!.deleteVersion({ groupId, version: ref(version), uploads }),
          `${capitalize(name)} est supprimée.`,
        );
      },
    });
  }

  function confirmDeletePost() {
    setConfirmation({
      title: `Supprimer « ${heading} » ?`,
      text:
        "L’article, toutes ses versions et ses images sont supprimés définitivement." +
        lossWarning(),
      action: "Supprimer l’article",
      run: () => act("Suppression…", (uploads) => actions!.deletePost({ groupId, uploads }), ""),
    });
  }

  /**
   * "Traduire": when the version to fill already holds something, asks first (it is replaced),
   * in the studio's window.
   */
  function startTranslation(direction: TranslationDirection) {
    const target = versions[direction.to];
    if (!target || !hasText(target) || untouched(target)) return void translateVersion(direction);
    setConfirmation({
      title: `Remplacer ${versionName(direction.to)} ?`,
      text:
        `Son titre, sa description, ses étiquettes et son texte sont remplacés par la traduction de ${versionName(direction.from)}, puis enregistrés.` +
        (target.published ? " Le site garde l’ancien texte jusqu’à « Publier… »." : ""),
      action: "Traduire et remplacer",
      run: () => void translateVersion(direction),
    });
  }

  /**
   * Fills the `to` version with the translation of the `from` one (created when missing,
   * replaced otherwise), shows it and saves the post: a draft stays a draft, an online version
   * keeps what its site shows until "Publier…".
   */
  async function translateVersion({ from, to }: TranslationDirection) {
    const source = versions[from];
    if (!translate || !source?.title.trim()) return;
    setTranslating(to);
    setTranslateError(undefined);
    setNotice(undefined);
    try {
      const result = await translate({
        site,
        from,
        to,
        title: source.title,
        description: source.description,
        labels: source.labels
          .split(",")
          .map((label) => label.trim())
          .filter(Boolean),
        content: source.content,
      });
      if (!result.ok) {
        setTranslateError(result.error);
        return;
      }
      const { title, description, labels, content, missingImages, missingBlocks, unsure } =
        result.fields;
      const now = latest.current;
      const base = now[to] ?? emptyVersion(to, source.date);
      const next: Versions = {
        ...now,
        [to]: {
          ...base,
          title,
          description,
          labels: labels.join(", "),
          content,
          revision: base.revision + 1,
          edited: true,
        },
      };
      setVersions(next);
      setTab(to);
      setDirty(true);
      saveVersions(next, (saved) =>
        translationNotice(
          saved.some((version) => version.locale === to && version.pending),
          missingImages,
          missingBlocks,
          unsure,
        ),
      );
    } finally {
      setTranslating(null);
    }
  }

  const heading = versions.fr?.title || versions.en?.title || "Nouvel article";
  // The page is named after the post (its breadcrumb below, and the browser tab), also once a new
  // post is saved and takes its address without a reload.
  useEffect(() => {
    document.title = `${heading} — VipGroup Studio`;
  }, [heading]);
  const current = versions[tab];
  const status = errors.form
    ? errors.form
    : errors.versions
      ? "Corrigez les champs signalés."
      : imageError
        ? imageError
        : translateError
          ? translateError
          : uploading
            ? "Envoi de l’image…"
            : translating
              ? "Traduction en cours… (jusqu’à une minute)"
              : (working ?? notice ?? (dirty ? "Modifications non enregistrées." : ""));
  const failed = Boolean(
    errors.form || errors.versions || (imageError && !uploading) || translateError,
  );
  const direction = translationDirection({ fr: versions.fr?.title, en: versions.en?.title }, tab);
  const busy = saving || acting || uploading > 0 || translating !== null;
  const online = all.some((version) => version.published);
  const canDeleteVersion = Boolean(
    actions && current && !current.published && versions[other(tab)],
  );

  const coverControls = cover ? (
    <div className="absolute top-3 right-3 z-10 flex flex-wrap justify-end gap-1.5">
      <button
        type="button"
        className={HERO_BUTTON}
        aria-label="Changer la photo de couverture"
        disabled={busy}
        onClick={() => coverInput.current?.click()}
      >
        {coverSending ? "Envoi…" : "Changer la photo"}
      </button>
      <button
        type="button"
        className={HERO_BUTTON}
        disabled={busy}
        onClick={() => coverChanged(null)}
      >
        Retirer la couverture
      </button>
    </div>
  ) : (
    <div className="post-hero-add flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-zinc-900/15 bg-zinc-900/[0.02] px-4 py-6 text-center">
      <button
        type="button"
        className={buttonClass.secondary}
        aria-describedby="cover-hint"
        disabled={busy}
        onClick={() => coverInput.current?.click()}
      >
        {coverSending ? "Envoi de la photo…" : "Ajouter une photo de couverture"}
      </button>
      <p id="cover-hint" className="max-w-sm text-xs text-muted-foreground">
        En haut de l’article, sur sa carte dans la liste et dans les partages (WhatsApp, Facebook…).
        Vous pouvez aussi la déposer ici.
      </p>
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <Breadcrumb
        items={[
          { label: "Studio", href: "/" },
          { label: "Blogs", href: "/blogs" },
          { label: heading },
        ]}
      />
      <h1 className="sr-only">{heading}</h1>

      {/* What acts on the whole post stays in view: languages, Traduire, display, saving, format. */}
      <div className="glass sticky top-3 z-30 flex flex-col gap-2 rounded-2xl p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Langue" className="flex flex-wrap gap-1.5">
            {LOCALES.map((locale) => {
              const version = versions[locale];
              const state = !version
                ? "à créer"
                : version.published
                  ? hasChanges(version)
                    ? "En ligne · modifié"
                    : "En ligne"
                  : version.id
                    ? "Brouillon"
                    : "Nouveau";
              return (
                <button
                  key={locale}
                  type="button"
                  role="tab"
                  id={`tab-${locale}`}
                  aria-selected={tab === locale}
                  aria-controls={`panel-${locale}`}
                  onClick={() => setTab(locale)}
                  className={
                    "h-9 rounded-xl px-3.5 text-sm transition " +
                    (tab === locale ? "bg-zinc-900 text-white" : "hover:bg-zinc-900/5")
                  }
                >
                  {LOCALE_NAMES[locale]} · {state}
                  {errors.versions?.[locale] && (
                    <span className="ml-1 text-danger">(à corriger)</span>
                  )}
                </button>
              );
            })}
          </div>
          {translate && (
            <TranslateButton
              direction={direction}
              translating={translating !== null}
              disabled={busy}
              onTranslate={startTranslation}
            />
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <DeviceSwitch device={device} onChange={setDevice} />
            {groupId &&
              current?.id &&
              // The preview shows what is saved: with unsaved changes, save first.
              (dirty ? (
                <button
                  type="button"
                  className={buttonClass.ghost}
                  disabled
                  aria-describedby="editor-status"
                >
                  Aperçu
                </button>
              ) : (
                <a
                  href={`/blogs/${groupId}/apercu/${tab}`}
                  target="_blank"
                  rel="noopener"
                  className={buttonClass.ghost}
                >
                  Aperçu
                </a>
              ))}
            <button
              type="button"
              className={buttonClass.secondary}
              onClick={onSave}
              disabled={busy}
            >
              {saving ? "Enregistrement…" : "Enregistrer"}
            </button>
            {actions && (
              <button
                type="button"
                className={buttonClass.primary}
                disabled={busy || publishable.length === 0}
                onClick={() =>
                  setChoosing(publishable.includes(tab) ? [tab] : publishable.slice(0, 1))
                }
              >
                Publier…
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {/* The text's toolbar (rich-text-editor.tsx) shows here. */}
          <div ref={setToolbarSlot} className="min-w-0" />
          <p
            id="editor-status"
            role="status"
            className={"ml-auto text-sm " + (failed ? "text-danger" : "text-muted-foreground")}
          >
            {status}
          </p>
        </div>
      </div>

      <input
        ref={coverInput}
        type="file"
        accept={BLOG_IMAGE_TYPES.join(",")}
        hidden
        tabIndex={-1}
        aria-hidden="true"
        data-testid="cover-file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ""; // the same file can be picked again
          void pickCover(file);
        }}
      />

      <div
        role="tabpanel"
        id={`panel-${tab}`}
        aria-labelledby={`tab-${tab}`}
        className="flex flex-col gap-4"
      >
        {current?.published && (
          <div className="glass flex flex-col items-start gap-3 rounded-2xl p-4 text-sm">
            <p>
              <strong className="font-semibold">En ligne sur {BLOG_SITE_NAMES[site]}.</strong>{" "}
              {hasChanges(current)
                ? "Vos modifications n’y sont pas encore visibles : « Publier… » les met en ligne."
                : "Vos modifications n’y seront visibles qu’une fois publiées (« Publier… »)."}
            </p>
            {actions && current.id && (
              <div className="flex flex-wrap gap-2">
                {hasChanges(current) && (
                  <button
                    type="button"
                    className={buttonClass.secondary}
                    disabled={busy}
                    onClick={() => confirmDiscard(current)}
                  >
                    Annuler les modifications
                  </button>
                )}
                <button
                  type="button"
                  className={buttonClass.secondary + " text-danger"}
                  disabled={busy}
                  onClick={() => confirmUnpublish(current)}
                >
                  Dépublier
                </button>
              </div>
            )}
          </div>
        )}

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <DeviceFrame device={device}>
            {current ? (
              <VersionCanvas
                key={`${tab}-${generation}`}
                version={current}
                errors={errors.versions?.[tab]}
                cover={cover}
                coverControls={coverControls}
                onCoverFile={busy ? undefined : (file) => void pickCover(file)}
                onChange={(change) => update(tab, change)}
                onImage={uploadImage}
                site={site}
                toolbarSlot={toolbarSlot}
              />
            ) : (
              <div className="glass flex flex-col items-start gap-3 rounded-2xl p-6 text-sm">
                <p>Pas encore de {VERSION_WORDS[tab]}.</p>
                {translate && direction?.to === tab && (
                  <p className="text-muted-foreground">
                    « Traduire » la crée à partir de {versionName(direction.from)} et l’enregistre
                    en brouillon.
                  </p>
                )}
                <button
                  type="button"
                  className={buttonClass.secondary}
                  disabled={translating !== null}
                  onClick={() => addVersion(tab)}
                >
                  Écrire {versionName(tab)} vous-même
                </button>
              </div>
            )}
          </DeviceFrame>

          <aside
            aria-labelledby="settings-title"
            className="glass flex flex-col gap-4 rounded-2xl p-5 lg:sticky lg:top-36"
          >
            <h2 id="settings-title" className="text-base font-semibold">
              Réglages
            </h2>
            {groupId ? (
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">Site</span>
                <p className="text-sm text-muted-foreground">
                  {BLOG_SITE_NAMES[site]}
                  {source && ` · ${BLOG_SOURCE_LABELS[source]}`}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="post-site" className="text-sm font-medium">
                  Site
                </label>
                <select
                  id="post-site"
                  value={site}
                  disabled={siteLocked || busy}
                  aria-describedby={siteLocked ? "post-site-note" : undefined}
                  onChange={(event) => {
                    setSite(event.target.value as BlogSite);
                    changed();
                  }}
                  className={inputClass}
                >
                  {BLOG_SITES.map((value) => (
                    <option key={value} value={value}>
                      {BLOG_SITE_NAMES[value]}
                    </option>
                  ))}
                </select>
                {siteLocked && (
                  <p id="post-site-note" className="text-xs text-muted-foreground">
                    Le site ne peut plus changer : des images ont déjà été envoyées pour lui.
                  </p>
                )}
              </div>
            )}
            {current && (
              <VersionSettings
                key={`${tab}-${generation}`}
                version={current}
                errors={errors.versions?.[tab]}
                onChange={(change) => update(tab, change)}
              />
            )}
            {actions && (canDeleteVersion || groupId) && (
              <div className="flex flex-col items-start gap-1 border-t border-border pt-4">
                {canDeleteVersion && current && (
                  <button
                    type="button"
                    className={buttonClass.ghost + " -ml-4 text-danger"}
                    disabled={busy}
                    onClick={() => confirmDeleteVersion(current)}
                  >
                    Supprimer cette version
                  </button>
                )}
                {groupId && (
                  <>
                    <button
                      type="button"
                      className={buttonClass.ghost + " -ml-4 text-danger"}
                      disabled={busy || online}
                      aria-describedby={online ? "delete-post-note" : undefined}
                      onClick={confirmDeletePost}
                    >
                      Supprimer l’article
                    </button>
                    {online && (
                      <p id="delete-post-note" className="text-xs text-muted-foreground">
                        Pour supprimer l’article, dépubliez d’abord ses versions en ligne.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </aside>
        </div>
      </div>

      {actions && (
        <Modal
          open={choosing !== null}
          title={`Publier « ${heading} »`}
          description={`Choisissez les versions à mettre en ligne sur ${BLOG_SITE_NAMES[site]}.`}
          onClose={() => setChoosing(null)}
        >
          <form
            className="flex flex-col gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (choosing?.length) publish(LOCALES.filter((locale) => choosing.includes(locale)));
            }}
          >
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">Versions</legend>
              {offered.map((version) => {
                const done = !publishable.includes(version.locale);
                return (
                  <label
                    key={version.locale}
                    className={
                      "flex items-center gap-3 rounded-2xl border border-border bg-white/60 px-4 py-3 " +
                      (done ? "opacity-60" : "cursor-pointer hover:bg-white/80")
                    }
                  >
                    <input
                      type="checkbox"
                      className="size-4 accent-zinc-900"
                      checked={done || Boolean(choosing?.includes(version.locale))}
                      disabled={done}
                      onChange={(event) =>
                        setChoosing((chosen) => {
                          const rest = (chosen ?? []).filter((l) => l !== version.locale);
                          return event.target.checked ? [...rest, version.locale] : rest;
                        })
                      }
                    />
                    <span className="flex flex-col">
                      <span className="font-medium">{capitalize(versionName(version.locale))}</span>
                      <span className="text-xs text-muted-foreground">
                        {done
                          ? "Déjà en ligne, sans modification"
                          : version.published
                            ? "En ligne : ses modifications seront publiées"
                            : "Brouillon : sera mis en ligne"}
                      </span>
                    </span>
                  </label>
                );
              })}
            </fieldset>
            <div className="flex justify-end gap-2">
              <button type="button" className={buttonClass.ghost} onClick={() => setChoosing(null)}>
                Annuler
              </button>
              <button type="submit" className={buttonClass.primary} disabled={!choosing?.length}>
                Publier
              </button>
            </div>
          </form>
        </Modal>
      )}

      <Modal
        open={confirmation !== null}
        title={confirmation?.title ?? ""}
        onClose={() => setConfirmation(null)}
      >
        <p className="text-sm text-muted-foreground">{confirmation?.text}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={buttonClass.ghost} onClick={() => setConfirmation(null)}>
            {confirmation?.back ?? "Annuler"}
          </button>
          <button
            type="button"
            className={buttonClass.danger}
            onClick={() => {
              const run = confirmation?.run;
              setConfirmation(null);
              run?.();
            }}
          >
            {confirmation?.action}
          </button>
        </div>
      </Modal>
    </div>
  );
}

/** The cover's buttons, on the photo. */
const HERO_BUTTON =
  "glass h-8 rounded-lg px-3 text-xs font-medium text-zinc-900 transition hover:bg-white/90 disabled:opacity-50";

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-note`} className="text-sm text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-note`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The post's title, typed on its cover: one line that wraps (Entrée adds nothing), growing with
 * the title.
 */
function TitleField({
  id,
  value,
  error,
  lang,
  placeholder = "Titre de l’article",
  onChange,
}: {
  id: string;
  value: string;
  error?: string;
  lang: string;
  /** Grey while empty: a template's example (D4), else "Titre de l’article". */
  placeholder?: string;
  onChange: (title: string) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  // Browsers without `field-sizing` (globals.css) get the height from here.
  useEffect(() => {
    const element = field.current;
    if (!element || (typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content"))) {
      return;
    }
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [value]);
  return (
    <>
      <label htmlFor={id} className="sr-only">
        Titre
      </label>
      <textarea
        ref={field}
        id={id}
        lang={lang}
        rows={1}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value.replace(/[\r\n]+/g, " "))}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.preventDefault();
        }}
        className="post-hero-title post-title-field"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-note` : undefined}
      />
      {error && (
        <p id={`${id}-note`} className="post-hero-error">
          {error}
        </p>
      )}
    </>
  );
}

const hasFiles = (event: DragEvent) => [...event.dataTransfer.types].includes("Files");

/**
 * A version as its post will look: the cover with the title typed on it (labels, date and reading
 * time from the settings), the description as the lead paragraph, then the text.
 */
function VersionCanvas({
  version,
  errors,
  cover,
  coverControls,
  onCoverFile,
  onChange,
  onImage,
  site,
  toolbarSlot,
}: {
  version: FormVersion;
  errors?: Partial<Record<BlogField, string>>;
  cover: string | null;
  /** The cover's buttons (on the photo, or in its place). */
  coverControls: ReactNode;
  /** A photo dropped on the cover (absent while the editor is busy). */
  onCoverFile?: (file: File | undefined) => void;
  onChange: (change: Partial<FormVersion>) => void;
  onImage: (file: File) => Promise<string | null>;
  site: BlogSite;
  toolbarSlot: HTMLElement | null;
}) {
  const [over, setOver] = useState(false);
  const id = (field: string) => `${version.locale}-${field}`;
  const meta = heroMeta(
    version.date,
    estimateReadTime(version.content, version.locale),
    version.locale,
  );
  return (
    <article className="post-canvas">
      <div
        className={over ? "post-hero-over" : undefined}
        onDragOver={(event) => {
          if (!onCoverFile || !hasFiles(event)) return;
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          if (!onCoverFile || !hasFiles(event)) return;
          event.preventDefault();
          setOver(false);
          onCoverFile([...event.dataTransfer.files].find((file) => file.type.startsWith("image/")));
        }}
      >
        <PostHero
          cover={cover}
          coverAlt="Couverture actuelle"
          labels={labelList(version.labels)}
          meta={meta}
          title={
            <TitleField
              id={id("title")}
              value={version.title}
              error={errors?.title}
              lang={version.locale}
              placeholder={version.template?.hints.title}
              onChange={(title) => onChange({ title })}
            />
          }
        >
          {coverControls}
        </PostHero>
      </div>
      <div className="post-body">
        <div className="flex flex-col items-start gap-1">
          {version.description.trim() ? (
            <p lang={version.locale} className="post-lead">
              {version.description}
            </p>
          ) : (
            <p
              className="post-lead post-lead-empty"
              lang={version.template ? version.locale : undefined}
            >
              {version.template?.hints.description ??
                "La description (réglages) s’affiche ici, en introduction."}
            </p>
          )}
          <button
            type="button"
            className="text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-zinc-900"
            onClick={() => document.getElementById(id("description"))?.focus()}
          >
            Modifier la description
          </button>
        </div>
        <RichTextEditor
          key={version.revision}
          value={version.content}
          onChange={(content) => onChange({ content })}
          label={`Contenu de ${versionName(version.locale)}`}
          lang={version.locale}
          onImage={onImage}
          site={site}
          toolbarSlot={toolbarSlot}
        />
        {errors?.content && <p className="text-sm text-danger">{errors.content}</p>}
      </div>
    </article>
  );
}

/** A version's settings, beside the canvas: its date, its Google description and its labels. */
function VersionSettings({
  version,
  errors,
  onChange,
}: {
  version: FormVersion;
  errors?: Partial<Record<BlogField, string>>;
  onChange: (change: Partial<FormVersion>) => void;
}) {
  const id = (field: string) => `${version.locale}-${field}`;
  const describe = (field: BlogField, hint?: string) => ({
    "aria-invalid": errors?.[field] ? true : undefined,
    "aria-describedby": errors?.[field] || hint ? `${id(field)}-note` : undefined,
  });
  const descriptionHint =
    `${version.description.length} caractères · 120 à 160 conseillés. ` +
    "Aussi en introduction, sous la couverture.";
  const labelsHint = "Séparées par des virgules, 10 au plus. Sur la couverture.";

  return (
    <section
      aria-labelledby={id("settings")}
      className="flex flex-col gap-4 border-t border-border pt-4"
    >
      <h3 id={id("settings")} className="text-sm font-semibold">
        {capitalize(versionName(version.locale))}
      </h3>
      <Field id={id("date")} label="Date affichée" error={errors?.date}>
        <input
          id={id("date")}
          type="date"
          className={inputClass}
          value={version.date}
          onChange={(event) => onChange({ date: event.target.value })}
          {...describe("date")}
        />
      </Field>
      <Field
        id={id("description")}
        label="Description Google"
        hint={descriptionHint}
        error={errors?.description}
      >
        <textarea
          id={id("description")}
          lang={version.locale}
          rows={5}
          className={inputClass + " h-auto py-2"}
          value={version.description}
          placeholder={version.template?.hints.description}
          onChange={(event) => onChange({ description: event.target.value })}
          {...describe("description", descriptionHint)}
        />
      </Field>
      <Field id={id("labels")} label="Étiquettes" hint={labelsHint} error={errors?.labels}>
        <input
          id={id("labels")}
          lang={version.locale}
          className={inputClass}
          value={version.labels}
          placeholder={version.template?.hints.labels}
          onChange={(event) => onChange({ labels: event.target.value })}
          {...describe("labels", labelsHint)}
        />
      </Field>
    </section>
  );
}
