"use client";

import { BLOG_SITE_NAMES, BLOG_SITES, slugify } from "@vipgroup/shared";
import type { BlogLocale, BlogSite, BlogSource } from "@vipgroup/shared";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import {
  checkBlogDraft,
  versionName,
  type BlogDraftErrors,
  type BlogField,
  type SaveBlogResult,
} from "../../lib/blog/draft";
import { BLOG_SOURCE_LABELS } from "../../lib/blog/filter";
import { buttonClass, inputClass } from "../ui/button";
import { RichTextEditor } from "./rich-text-editor";

/** A language version as the editor opens it (content as HTML). */
export interface EditorVersion {
  id?: string;
  updatedAt?: string;
  locale: BlogLocale;
  /** Online: shown, not editable (publishing comes later). */
  published: boolean;
  title: string;
  slug: string;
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
}

interface FormVersion extends Omit<EditorVersion, "labels"> {
  /** As typed: "Schengen, Guide". */
  labels: string;
  /** The slug follows the title until it is edited by hand (new versions only). */
  slugTouched: boolean;
}

const LOCALES: BlogLocale[] = ["fr", "en"];
const LOCALE_NAMES: Record<BlogLocale, string> = { fr: "Français", en: "Anglais" };

/** Today in the PC's time zone, YYYY-MM-DD. */
const today = () => new Date().toLocaleDateString("sv-SE");

const emptyVersion = (locale: BlogLocale, date: string): FormVersion => ({
  locale,
  published: false,
  title: "",
  slug: "",
  description: "",
  labels: "",
  date,
  content: "",
  slugTouched: false,
});

function initialVersions(post: EditorPost): Partial<Record<BlogLocale, FormVersion>> {
  const versions: Partial<Record<BlogLocale, FormVersion>> = {};
  for (const locale of LOCALES) {
    const version = post.versions[locale];
    if (version)
      versions[locale] = { ...version, labels: version.labels.join(", "), slugTouched: true };
  }
  // A new post starts with its French version.
  if (!versions.fr && !versions.en) versions.fr = emptyVersion("fr", today());
  return versions;
}

/** A post's editor: its versions in tabs, saved together as drafts. */
export function BlogEditor({
  post,
  save,
}: {
  post: EditorPost;
  save: (draft: unknown) => Promise<SaveBlogResult>;
}) {
  const [groupId, setGroupId] = useState(post.groupId);
  const [site, setSite] = useState(post.site);
  const [versions, setVersions] = useState(() => initialVersions(post));
  const [tab, setTab] = useState<BlogLocale>(() => (initialVersions(post).fr ? "fr" : "en"));
  const [errors, setErrors] = useState<BlogDraftErrors>({});
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [saving, startSaving] = useTransition();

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
      const next = { ...current, ...change };
      if (change.title !== undefined && !current.slugTouched) next.slug = slugify(change.title);
      return { ...previous, [locale]: next };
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
        slug: version.slug,
        description: version.description,
        labels: version.labels.split(","),
        date: version.date,
        content: version.content,
      })),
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
            next[saved.locale] = {
              ...version,
              id: saved.id,
              updatedAt: saved.updatedAt,
              slugTouched: true,
            };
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

  const heading = versions.fr?.title || versions.en?.title || "Nouvel article";
  const current = versions[tab];
  const status = errors.form
    ? errors.form
    : errors.versions
      ? "Corrigez les champs signalés."
      : (notice ?? (dirty ? "Modifications non enregistrées." : ""));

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
          <label className="flex max-w-xs flex-col gap-1.5 text-sm font-medium">
            Site
            <select
              value={site}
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
          </label>
        )}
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
          <VersionFields
            key={tab}
            version={current}
            errors={errors.versions?.[tab]}
            onChange={(change) => update(tab, change)}
          />
        ) : (
          <div className="glass flex flex-col items-start gap-3 rounded-2xl p-6 text-sm">
            <p>Pas encore de {versionName(tab)}.</p>
            <button type="button" className={buttonClass.secondary} onClick={() => addVersion(tab)}>
              Ajouter {versionName(tab)}
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-4 border-t border-border pt-4">
        <button
          type="button"
          className={buttonClass.primary}
          onClick={onSave}
          disabled={saving || editable.length === 0}
        >
          {saving ? "Enregistrement…" : "Enregistrer le brouillon"}
        </button>
        <p
          role="status"
          className={
            "text-sm " + (errors.form || errors.versions ? "text-danger" : "text-muted-foreground")
          }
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
}: {
  version: FormVersion;
  errors?: Partial<Record<BlogField, string>>;
  onChange: (change: Partial<FormVersion>) => void;
}) {
  const readOnly = version.published;
  const id = (field: string) => `${version.locale}-${field}`;
  const describe = (field: BlogField, hint?: string) => ({
    "aria-invalid": errors?.[field] ? true : undefined,
    "aria-describedby": errors?.[field] || hint ? `${id(field)}-note` : undefined,
  });
  const slugHint = `Adresse de l’article : …/blog/${version.slug || "…"}`;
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
      <Field id={id("slug")} label="Lien (slug)" hint={slugHint} error={errors?.slug}>
        <input
          id={id("slug")}
          className={inputClass + " font-mono"}
          value={version.slug}
          disabled={readOnly}
          onChange={(event) => onChange({ slug: event.target.value, slugTouched: true })}
          {...describe("slug", slugHint)}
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
          value={version.content}
          onChange={(content) => onChange({ content })}
          label={`Contenu de ${versionName(version.locale)}`}
          readOnly={readOnly}
        />
      </div>
    </div>
  );
}
