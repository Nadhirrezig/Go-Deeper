"use client";

import { BLOG_SITE_NAMES, BLOG_SITES } from "@vipgroup/shared";
import type { BlogLocale, BlogSite, BlogSource } from "@vipgroup/shared";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import {
  checkBlogDraft,
  versionName,
  type BlogDraftErrors,
  type BlogField,
  type SaveBlogResult,
} from "../../lib/blog/draft";
import { BLOG_SOURCE_LABELS } from "../../lib/blog/filter";
import { BLOG_IMAGE_TYPES, hasStudioImage } from "../../lib/blog/images";
import type { TranslateActionResult, TranslateField } from "../../lib/blog/translate";
import { buttonClass, inputClass } from "../ui/button";
import { RichTextEditor } from "./rich-text-editor";
import { uploadImageRequest, type UploadImage } from "./upload-image";

/** A language version as the editor opens it (content as HTML). */
export interface EditorVersion {
  id?: string;
  updatedAt?: string;
  locale: BlogLocale;
  /** Online: shown, not editable (publishing comes later). */
  published: boolean;
  title: string;
  description: string;
  labels: string[];
  date: string;
  content: string;
}

export interface EditorPost {
  groupId?: string;
  site: BlogSite;
  source?: BlogSource;
  versions: Partial<Record<BlogLocale, EditorVersion>>;
  /** The cover as the studio shows it (/blog-media/…), or null. */
  coverImage?: string | null;
}

interface FormVersion extends Omit<EditorVersion, "labels"> {
  /** As typed: "Schengen, Guide". */
  labels: string;
  /** Bumped when the content is replaced (a translation): the text editor starts afresh. */
  revision: number;
}

const LOCALES: BlogLocale[] = ["fr", "en"];
const LOCALE_NAMES: Record<BlogLocale, string> = { fr: "Français", en: "Anglais" };
/** "Cet article n’existe pas encore en français", "Traduire en anglais". */
const LANGUAGE_WORDS: Record<BlogLocale, string> = { fr: "français", en: "anglais" };

const FIELD_NAMES: Record<TranslateField, string> = {
  title: "le titre",
  description: "la description",
  labels: "les étiquettes",
  content: "le texte",
};

/** What to tell the team once a translation is in: what to check, if anything. */
function translationNotice(missingImages: number, unsure: TranslateField[]): string {
  const checks = [
    ...(unsure.length
      ? [
          `${unsure.map((field) => FIELD_NAMES[field]).join(", ")} (peut-être pas dans la bonne langue)`,
        ]
      : []),
    ...(missingImages > 0 ? [`${missingImages} image(s) n’ont pas suivi, ajoutez-les`] : []),
  ];
  return checks.length
    ? `Traduction prête. À vérifier : ${checks.join(" ; ")}. Relisez, puis enregistrez.`
    : "Traduction prête : relisez-la, puis enregistrez.";
}

/** Today in the PC's time zone, YYYY-MM-DD. */
const today = () => new Date().toLocaleDateString("sv-SE");

const emptyVersion = (locale: BlogLocale, date: string): FormVersion => ({
  locale,
  published: false,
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
    if (version) versions[locale] = { ...version, labels: version.labels.join(", "), revision: 0 };
  }
  // A new post starts with its French version.
  if (!versions.fr && !versions.en) versions.fr = emptyVersion("fr", today());
  return versions;
}

/** A post's editor: its versions in tabs, saved together as drafts. */
export function BlogEditor({
  post,
  save,
  upload = uploadImageRequest,
  translate,
}: {
  post: EditorPost;
  save: (draft: unknown) => Promise<SaveBlogResult>;
  /** Sends an image to the post's site bucket (tests replace it). */
  upload?: UploadImage;
  /** AI translation of a version into the other language; absent when not set up. */
  translate?: (input: unknown) => Promise<TranslateActionResult>;
}) {
  const [groupId, setGroupId] = useState(post.groupId);
  const [site, setSite] = useState(post.site);
  const [versions, setVersions] = useState(() => initialVersions(post));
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
      return { ...previous, [locale]: { ...current, ...change } };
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

  const editable = LOCALES.map((locale) => versions[locale]).filter(
    (version): version is FormVersion => Boolean(version && !version.published),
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
    if (src) {
      setCover(src);
      changed();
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

  function onSave() {
    const draft = {
      groupId,
      site,
      versions: editable.map((version) => ({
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
    };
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
          if (version)
            next[saved.locale] = { ...version, id: saved.id, updatedAt: saved.updatedAt };
        }
        return next;
      });
      if (!groupId) {
        setGroupId(result.groupId);
        // The post now has its own address (no reload: the editor keeps its state).
        window.history.replaceState(null, "", `/blogs/${result.groupId}`);
      }
      setDirty(false);
      setNotice("Brouillon enregistré.");
    });
  }

  /**
   * Fills the `target` version with the translation of the other one (created when missing,
   * replaced otherwise). Nothing is saved: the team rereads it first.
   */
  async function translateInto(target: BlogLocale) {
    const source = versions[target === "fr" ? "en" : "fr"];
    if (!translate || !source?.title.trim()) return;
    const existing = versions[target];
    if (
      existing &&
      !window.confirm(
        `Remplacer le titre, la description, les étiquettes et le contenu de ${versionName(target)} par une nouvelle traduction ?`,
      )
    ) {
      return;
    }
    setTranslating(target);
    setTranslateError(undefined);
    setNotice(undefined);
    try {
      const result = await translate({
        site,
        from: source.locale,
        to: target,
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
      const { title, description, labels, content, missingImages, unsure } = result.fields;
      setVersions((previous) => {
        const base = previous[target] ?? emptyVersion(target, source.date);
        return {
          ...previous,
          [target]: {
            ...base,
            title,
            description,
            labels: labels.join(", "),
            content,
            revision: base.revision + 1,
          },
        };
      });
      setTab(target);
      setDirty(true);
      setNotice(translationNotice(missingImages, unsure));
    } finally {
      setTranslating(null);
    }
  }

  const heading = versions.fr?.title || versions.en?.title || "Nouvel article";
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
              : (notice ?? (dirty ? "Modifications non enregistrées." : ""));
  const failed = Boolean(
    errors.form || errors.versions || (imageError && !uploading) || translateError,
  );
  const other = (locale: BlogLocale): BlogLocale => (locale === "fr" ? "en" : "fr");
  /** "Traduire depuis la version …" is offered when the other version has a title. */
  const canTranslateInto = (locale: BlogLocale) =>
    Boolean(translate && versions[other(locale)]?.title.trim() && !versions[locale]?.published);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight break-words">{heading}</h1>
        {groupId ? (
          <p className="text-sm text-muted-foreground">
            {BLOG_SITE_NAMES[site]}
            {post.source && ` · ${BLOG_SOURCE_LABELS[post.source]}`}
          </p>
        ) : (
          <div className="flex max-w-md flex-col gap-1.5">
            <label htmlFor="post-site" className="text-sm font-medium">
              Site
            </label>
            <select
              id="post-site"
              value={site}
              disabled={siteLocked}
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
            disabled={uploading > 0 || editable.length === 0}
            onClick={() => coverInput.current?.click()}
          >
            {cover ? "Changer l’image" : "Choisir une image"}
          </button>
          {cover && (
            <button
              type="button"
              className={buttonClass.ghost}
              disabled={editable.length === 0}
              onClick={() => {
                setCover(null);
                changed();
              }}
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

      <div role="tablist" aria-label="Langue" className="flex flex-wrap gap-2">
        {LOCALES.map((locale) => {
          const version = versions[locale];
          const state = !version
            ? "—"
            : version.published
              ? "En ligne"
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
              {errors.versions?.[locale] && <span className="ml-1 text-danger">(à corriger)</span>}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {current ? (
          <>
            {!versions[other(tab)] && (
              // A post in one language only: say so, and offer the other one right here.
              <div className="glass mb-4 flex flex-col items-start gap-3 rounded-2xl p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                <p>Cet article n’existe pas encore en {LANGUAGE_WORDS[other(tab)]}.</p>
                <div className="flex flex-wrap gap-2">
                  {canTranslateInto(other(tab)) && (
                    <button
                      type="button"
                      className={buttonClass.primary}
                      disabled={translating !== null}
                      onClick={() => void translateInto(other(tab))}
                    >
                      Traduire en {LANGUAGE_WORDS[other(tab)]}
                    </button>
                  )}
                  <button
                    type="button"
                    className={buttonClass.secondary}
                    disabled={translating !== null}
                    onClick={() => {
                      addVersion(other(tab));
                      setTab(other(tab));
                    }}
                  >
                    Écrire {versionName(other(tab))}
                  </button>
                </div>
              </div>
            )}
            {canTranslateInto(tab) && (
              <div className="mb-4">
                <button
                  type="button"
                  className={buttonClass.ghost}
                  disabled={translating !== null}
                  onClick={() => void translateInto(tab)}
                >
                  Retraduire depuis {versionName(other(tab))}
                </button>
              </div>
            )}
            <VersionFields
              key={tab}
              version={current}
              errors={errors.versions?.[tab]}
              onChange={(change) => update(tab, change)}
              onImage={uploadImage}
            />
          </>
        ) : (
          <div className="glass flex flex-col items-start gap-3 rounded-2xl p-6 text-sm">
            <p>Pas encore de {versionName(tab)}.</p>
            <div className="flex flex-wrap gap-2">
              {canTranslateInto(tab) && (
                <button
                  type="button"
                  className={buttonClass.primary}
                  disabled={translating !== null}
                  onClick={() => void translateInto(tab)}
                >
                  Traduire depuis {versionName(other(tab))}
                </button>
              )}
              <button
                type="button"
                className={buttonClass.secondary}
                disabled={translating !== null}
                onClick={() => addVersion(tab)}
              >
                Ajouter {versionName(tab)}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-4 border-t border-border pt-4">
        <button
          type="button"
          className={buttonClass.primary}
          onClick={onSave}
          disabled={saving || uploading > 0 || translating !== null || editable.length === 0}
        >
          {saving ? "Enregistrement…" : "Enregistrer le brouillon"}
        </button>
        <p
          role="status"
          className={"text-sm " + (failed ? "text-danger" : "text-muted-foreground")}
        >
          {status}
        </p>
      </div>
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
}: {
  version: FormVersion;
  errors?: Partial<Record<BlogField, string>>;
  onChange: (change: Partial<FormVersion>) => void;
  onImage: (file: File) => Promise<string | null>;
}) {
  const readOnly = version.published;
  const id = (field: string) => `${version.locale}-${field}`;
  const describe = (field: BlogField, hint?: string) => ({
    "aria-invalid": errors?.[field] ? true : undefined,
    "aria-describedby": errors?.[field] || hint ? `${id(field)}-note` : undefined,
  });
  const descriptionHint = `${version.description.length} caractères · 120 à 160 conseillés (Google)`;
  const labelsHint = "Séparées par des virgules, 10 au plus.";

  return (
    <div className="flex flex-col gap-4">
      {readOnly && (
        <p className="glass rounded-xl p-4 text-sm">
          Cette version est en ligne : elle ne peut pas encore être modifiée ici (cela viendra avec
          la publication).
        </p>
      )}
      <Field id={id("title")} label="Titre" error={errors?.title}>
        <input
          id={id("title")}
          className={inputClass}
          value={version.title}
          disabled={readOnly}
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
          disabled={readOnly}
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
            disabled={readOnly}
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
            disabled={readOnly}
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
          readOnly={readOnly}
          onImage={onImage}
        />
      </div>
    </div>
  );
}
