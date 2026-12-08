"use client";

import { BLOG_SITE_NAMES, BLOG_SITES } from "@vipgroup/shared";
import type { BlogLocale, BlogSite } from "@vipgroup/shared";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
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
import type { TranslateActionResult, TranslateField } from "../../lib/blog/translate";
import { Breadcrumb } from "../ui/breadcrumb";
import { buttonClass, inputClass } from "../ui/button";
import { Modal } from "../ui/modal";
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

function initialVersions(post: EditorPost): Partial<Record<BlogLocale, FormVersion>> {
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
  // A new post starts with its French version.
  if (!versions.fr && !versions.en) versions.fr = emptyVersion("fr", today());
  return versions;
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
 */
export function BlogEditor({
  post,
  save,
  actions,
  upload = uploadImageRequest,
  translate,
  leave = (href) => window.location.assign(href),
}: {
  post: EditorPost;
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
  const [versions, setVersions] = useState(() => initialVersions(post));
  /** Bumped when the post is reloaded from the server: the fields start afresh. */
  const [generation, setGeneration] = useState(0);
  const [acting, startActing] = useTransition();
  const [working, setWorking] = useState<string>();
  const [choosing, setChoosing] = useState<BlogLocale[] | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [tab, setTab] = useState<BlogLocale>(() => (initialVersions(post).fr ? "fr" : "en"));
  const [errors, setErrors] = useState<BlogDraftErrors>({});
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [saving, startSaving] = useTransition();
  const [cover, setCover] = useState(post.coverImage ?? null);
  const [uploading, setUploading] = useState(0);
  const [imageError, setImageError] = useState<string>();
  const [translating, setTranslating] = useState<BlogLocale | null>(null);
  const [translateError, setTranslateError] = useState<string>();
  const coverInput = useRef<HTMLInputElement>(null);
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
      if (result.ok) return result.src;
      setImageError(result.error);
      return null;
    } finally {
      setUploading((count) => count - 1);
    }
  }

  async function pickCover(file: File | undefined) {
    if (!file) return;
    const src = await uploadImage(file);
    if (src) coverChanged(src);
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

  /** The post as saved: every version (an online one's changes are kept apart by the server). */
  function draftOf(from: Versions) {
    return {
      groupId,
      site,
      versions: LOCALES.flatMap((locale) => {
        const version = from[locale];
        return version
          ? [
              {
                id: version.id,
                updatedAt: version.updatedAt,
                locale: version.locale,
                title: version.title,
                description: version.description,
                labels: version.labels.split(","),
                date: version.date,
                content: version.content,
              },
            ]
          : [];
      }),
      coverImage: cover,
    };
  }

  /** What "Enregistrer" says once saved. */
  const savedNotice = (from: Versions) => (saved: SavedBlogVersion[]) =>
    saved.some((version) => version.pending)
      ? "Enregistré. Les modifications d’une version en ligne restent invisibles sur le site jusqu’à « Publier »."
      : saved.some((version) => !from[version.locale]?.published)
        ? "Brouillon enregistré."
        : "Enregistré.";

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
        window.history.replaceState(null, "", `/blogs/${result.groupId}`);
      }
      setDirty(false);
      setNotice(noticeFor(result.versions));
    });
  }

  const onSave = () => saveVersions(versions);

  /** The editor as the server now has the post (after Publier, Dépublier…). */
  function reset(next: EditorPost) {
    const fresh = initialVersions(next);
    setGroupId(next.groupId);
    setSite(next.site);
    setSource(next.source);
    setVersions(fresh);
    setCover(next.coverImage ?? null);
    setGeneration((value) => value + 1);
    setErrors({});
    setDirty(false);
    setTab((open) => (fresh[open] ? open : fresh.fr ? "fr" : "en"));
    if (!groupId && next.groupId) window.history.replaceState(null, "", `/blogs/${next.groupId}`);
  }

  /** Runs a server action; the editor then shows the post as it now is, and `done` or the errors. */
  function act(label: string, run: () => Promise<BlogEditorResult>, done: string) {
    setNotice(undefined);
    setErrors({});
    setWorking(label);
    startActing(async () => {
      try {
        const result = await run();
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

  /** Versions "Publier…" can put online: drafts, and online ones with changes. */
  const publishable = LOCALES.filter((locale) => {
    const version = versions[locale];
    return version && (!version.published || hasChanges(version));
  });

  function publish(locales: BlogLocale[]) {
    setChoosing(null);
    const saveFirst = dirty || !groupId || all.some((version) => !version.id);
    const draft = draftOf(versions);
    if (saveFirst) {
      const checked = checkBlogDraft(draft);
      if (!checked.ok) return showErrors(checked.errors);
    }
    act(
      "Publication…",
      () =>
        actions!.publish(
          saveFirst ? { draft, locales } : { groupId, versions: all.map(ref), locales },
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
          () => actions!.unpublish({ groupId, version: ref(version) }),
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
          () => actions!.discard({ groupId, version: ref(version) }),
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
          () => actions!.deleteVersion({ groupId, version: ref(version) }),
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
      run: () => act("Suppression…", () => actions!.deletePost({ groupId }), ""),
    });
  }

  /**
   * "Traduire": when the version to fill already holds something, asks first (it is replaced),
   * in the studio's window.
   */
  function startTranslation(direction: TranslationDirection) {
    const target = versions[direction.to];
    if (!target || !hasText(target)) return void translateVersion(direction);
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

  return (
    <div className="flex flex-col gap-6">
      <Breadcrumb
        items={[
          { label: "Studio", href: "/" },
          { label: "Blogs", href: "/blogs" },
          { label: heading },
        ]}
      />
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight break-words">{heading}</h1>
        {groupId ? (
          <p className="text-sm text-muted-foreground">
            {BLOG_SITE_NAMES[site]}
            {source && ` · ${BLOG_SOURCE_LABELS[source]}`}
          </p>
        ) : (
          <div className="flex max-w-md flex-col gap-1.5">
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
              className={inputClass + " max-w-xs"}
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
      </div>

      <div className="flex flex-col gap-2">
        <span id="cover-label" className="text-sm font-medium">
          Image de couverture
        </span>
        <div className="flex flex-wrap items-end gap-3">
          {cover && (
            // eslint-disable-next-line @next/next/no-img-element -- a studio preview, not a page
            <img
              src={cover}
              alt="Couverture actuelle"
              className="h-32 w-56 rounded-xl object-cover ring-1 ring-zinc-900/10"
            />
          )}
          <button
            type="button"
            className={buttonClass.secondary}
            aria-describedby="cover-label"
            disabled={busy}
            onClick={() => coverInput.current?.click()}
          >
            {cover ? "Changer l’image" : "Choisir une image"}
          </button>
          {cover && (
            <button
              type="button"
              className={buttonClass.ghost}
              disabled={busy}
              onClick={() => coverChanged(null)}
            >
              Retirer la couverture
            </button>
          )}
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
        </div>
        <p className="text-xs text-muted-foreground">
          En haut de l’article, sur sa carte dans la liste et dans les partages (WhatsApp,
          Facebook…).
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Langue" className="flex flex-wrap gap-2">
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
                  "h-9 rounded-full px-4 text-sm transition " +
                  (tab === locale ? "bg-zinc-900 text-white" : "glass hover:bg-white/80")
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
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {current ? (
          <>
            {current.published && (
              <div className="glass mb-4 flex flex-col items-start gap-3 rounded-2xl p-4 text-sm">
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
            <VersionFields
              key={`${tab}-${generation}`}
              version={current}
              errors={errors.versions?.[tab]}
              onChange={(change) => update(tab, change)}
              onImage={uploadImage}
              site={site}
            />
          </>
        ) : (
          <div className="glass flex flex-col items-start gap-3 rounded-2xl p-6 text-sm">
            <p>Pas encore de {VERSION_WORDS[tab]}.</p>
            {translate && direction?.to === tab && (
              <p className="text-muted-foreground">
                « Traduire » la crée à partir de {versionName(direction.from)} et l’enregistre en
                brouillon.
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
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
        <button type="button" className={buttonClass.secondary} onClick={onSave} disabled={busy}>
          {saving ? "Enregistrement…" : "Enregistrer"}
        </button>
        {actions && (
          <button
            type="button"
            className={buttonClass.primary}
            disabled={busy || publishable.length === 0}
            onClick={() => setChoosing(publishable.includes(tab) ? [tab] : publishable.slice(0, 1))}
          >
            Publier…
          </button>
        )}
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
        <p
          id="editor-status"
          role="status"
          className={"text-sm " + (failed ? "text-danger" : "text-muted-foreground")}
        >
          {status}
        </p>
      </div>

      {actions && (canDeleteVersion || groupId) && (
        <div className="flex flex-wrap items-center gap-3">
          {canDeleteVersion && current && (
            <button
              type="button"
              className={buttonClass.ghost + " text-danger"}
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
                className={buttonClass.ghost + " text-danger"}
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
              {all.map((version) => {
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

function VersionFields({
  version,
  errors,
  onChange,
  onImage,
  site,
}: {
  version: FormVersion;
  errors?: Partial<Record<BlogField, string>>;
  onChange: (change: Partial<FormVersion>) => void;
  onImage: (file: File) => Promise<string | null>;
  site: BlogSite;
}) {
  const id = (field: string) => `${version.locale}-${field}`;
  const describe = (field: BlogField, hint?: string) => ({
    "aria-invalid": errors?.[field] ? true : undefined,
    "aria-describedby": errors?.[field] || hint ? `${id(field)}-note` : undefined,
  });
  const descriptionHint = `${version.description.length} caractères · 120 à 160 conseillés (Google)`;
  const labelsHint = "Séparées par des virgules, 10 au plus.";

  return (
    <div className="flex flex-col gap-4">
      <Field id={id("title")} label="Titre" error={errors?.title}>
        <input
          id={id("title")}
          className={inputClass}
          value={version.title}
          onChange={(event) => onChange({ title: event.target.value })}
          {...describe("title")}
        />
      </Field>
      <Field
        id={id("description")}
        label="Description (référencement)"
        hint={descriptionHint}
        error={errors?.description}
      >
        <textarea
          id={id("description")}
          rows={3}
          className={inputClass + " h-auto py-2"}
          value={version.description}
          onChange={(event) => onChange({ description: event.target.value })}
          {...describe("description", descriptionHint)}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={id("labels")} label="Étiquettes" hint={labelsHint} error={errors?.labels}>
          <input
            id={id("labels")}
            className={inputClass}
            value={version.labels}
            onChange={(event) => onChange({ labels: event.target.value })}
            {...describe("labels", labelsHint)}
          />
        </Field>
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
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Contenu</span>
        <RichTextEditor
          key={version.revision}
          value={version.content}
          onChange={(content) => onChange({ content })}
          label={`Contenu de ${versionName(version.locale)}`}
          onImage={onImage}
          site={site}
        />
        {errors?.content && <p className="text-sm text-danger">{errors.content}</p>}
      </div>
    </div>
  );
}
