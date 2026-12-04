import type { BlogLocale, BlogPost, BlogSite, BlogSource } from "@vipgroup/shared";
import type { BlogDraftErrors } from "./draft";
import type { BlogPostGroup } from "./editor";
import { textToHtml } from "./html";
import { coverToStudio, toStudioImages } from "./images";

/** A language version as the editor opens it (content as HTML). */
export interface EditorVersion {
  id?: string;
  updatedAt?: string;
  locale: BlogLocale;
  /** On its site. Its fields are then what the team saved since (`pending`), if anything. */
  published: boolean;
  /** Online, with saved changes the site does not show yet ("Publier" puts them online). */
  hasPending: boolean;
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

/** What the editor's buttons get back: the post as it now is (null once deleted). */
export type BlogEditorResult =
  | { ok: true; post: EditorPost | null }
  | { ok: false; errors: BlogDraftErrors; post?: EditorPost | null };

/** Publier / Dépublier / Annuler les modifications / Supprimer (server actions). */
export interface BlogEditorActions {
  publish: (input: unknown) => Promise<BlogEditorResult>;
  unpublish: (input: unknown) => Promise<BlogEditorResult>;
  discard: (input: unknown) => Promise<BlogEditorResult>;
  deleteVersion: (input: unknown) => Promise<BlogEditorResult>;
  deletePost: (input: unknown) => Promise<BlogEditorResult>;
}

/**
 * What the studio shows of a version: the changes saved since it went online, when there are
 * some, else the row itself (n8n's plain text as paragraphs). Images keep the sites' address.
 */
export function shownVersion(version: BlogPost) {
  const pending = version.status === "published" ? version.pending : null;
  if (pending) return { ...pending, hasPending: true };
  return {
    title: version.title,
    description: version.description,
    labels: version.labels,
    content: version.contentFormat === "text" ? textToHtml(version.content) : version.content,
    date: version.date,
    readTime: version.readTime,
    coverImage: version.coverImage,
    hasPending: false,
  };
}

/**
 * The post as the editor opens it, its images read from the site's bucket through the studio
 * (/blog-media/…). The cover is the first version's that has one.
 */
export function toEditorPost(group: BlogPostGroup): EditorPost {
  const byAge = [...group.versions].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const shown = new Map(group.versions.map((version) => [version.id, shownVersion(version)]));
  const cover = byAge.map((version) => shown.get(version.id)!.coverImage).find(Boolean) ?? null;
  return {
    groupId: group.groupId,
    site: group.site,
    source: byAge[0]?.source,
    coverImage: coverToStudio(cover, group.site),
    versions: Object.fromEntries(
      group.versions.map((version) => {
        const fields = shown.get(version.id)!;
        return [
          version.locale,
          {
            id: version.id,
            updatedAt: version.updatedAt,
            locale: version.locale,
            published: version.status === "published",
            hasPending: fields.hasPending,
            title: fields.title,
            description: fields.description,
            labels: fields.labels,
            date: fields.date,
            content: toStudioImages(fields.content, group.site),
          },
        ];
      }),
    ),
  };
}
