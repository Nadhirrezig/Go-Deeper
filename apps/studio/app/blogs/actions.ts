"use server";

import type { Pool } from "pg";
import { getBlogPool } from "../../lib/blog/db";
import { checkBlogDraft, type SaveBlogResult } from "../../lib/blog/draft";
import { getBlogPostGroup, saveBlogPostDraft } from "../../lib/blog/editor";
import { toEditorPost, type BlogEditorResult, type EditorPost } from "../../lib/blog/editor-view";
import { onlineImages, removeBlogImages } from "../../lib/blog/image-upload";
import { localImageStore } from "../../lib/blog/image-store";
import { readUploads, type BlogImage } from "../../lib/blog/images";
import { removeUnusedImages, sweepLocalImages } from "../../lib/blog/unused-images";
import {
  deleteBlogPost,
  deleteBlogVersion,
  discardBlogChanges,
  draftPublishProblems,
  publishBlogVersions,
  readLocales,
  readVersionRef,
  unpublishBlogVersion,
  type BlogActionResult,
  type VersionRef,
} from "../../lib/blog/publish";
import {
  BlogTranslateError,
  readTranslateInput,
  translateBlogVersion,
  translateConfigFromEnv,
  type TranslateActionResult,
} from "../../lib/blog/translate";

/**
 * "Enregistrer le brouillon": checks the draft again (it comes from the browser), then saves it.
 * Problems come back as French messages, not exceptions.
 */
const NO_DATABASE = {
  ok: false as const,
  errors: { form: "BLOG_DATABASE_URL n’est pas configuré : ajoutez-le au fichier .env." },
};
const UNREADABLE = {
  ok: false as const,
  errors: { form: "Demande illisible : rechargez la page." },
};

export async function saveBlogDraftAction(input: unknown): Promise<SaveBlogResult> {
  const checked = checkBlogDraft(input);
  if (!checked.ok) return checked;
  const pool = getBlogPool();
  if (!pool) return NO_DATABASE;
  try {
    return await saveBlogPostDraft(pool, checked.draft);
  } catch (error) {
    console.error("[studio] blog save:", error);
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, errors: { form: `Enregistrement impossible : ${message}` } };
  }
}

/**
 * "Traduire": asks the n8n workflow for a translation. Nothing is saved here: the editor fills the
 * other version with it, then saves the post as "Enregistrer" does.
 */
export async function translateBlogVersionAction(input: unknown): Promise<TranslateActionResult> {
  const request = readTranslateInput(input);
  if (!request) return { ok: false, error: "Traduction illisible : rechargez la page." };
  const config = translateConfigFromEnv();
  if (!config) return { ok: false, error: "La traduction n’est pas configurée dans le studio." };
  try {
    return { ok: true, fields: await translateBlogVersion(request, config) };
  } catch (error) {
    if (error instanceof BlogTranslateError) return { ok: false, error: error.message };
    console.error("[studio] blog translate:", error);
    return { ok: false, error: "Traduction impossible : erreur inattendue du studio." };
  }
}

/** The post as the editor shows it now, or null once deleted. */
async function freshPost(pool: Pool, groupId: string): Promise<EditorPost | null> {
  const group = await getBlogPostGroup(pool, groupId);
  return group ? toEditorPost(group) : null;
}

/** Runs one of the buttons below; an unexpected error comes back as a French message. */
async function runBlogAction(
  what: string,
  work: (pool: Pool) => Promise<BlogEditorResult>,
): Promise<BlogEditorResult> {
  const pool = getBlogPool();
  if (!pool) return NO_DATABASE;
  try {
    return await work(pool);
  } catch (error) {
    console.error(`[studio] blog ${what}:`, error);
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, errors: { form: `${what} impossible : ${message}` } };
  }
}

/**
 * The result of a confirmed action on a post, with the post as it now is. Once it is done, the
 * photos the post stopped using (and the editor's `uploads` it does not hold) leave their bucket:
 * the editor reloads, its undo history goes (unused-images.ts).
 */
async function withPost(
  pool: Pool,
  groupId: string,
  result: BlogActionResult,
  uploads: BlogImage[],
): Promise<BlogEditorResult> {
  if (result.ok) await removeUnusedImages(pool, groupId, removeBlogImages, uploads);
  const post = await freshPost(pool, groupId);
  return result.ok ? { ok: true, post } : { ...result, post };
}

/** `{ groupId, version, uploads }` as sent by the editor, or null. */
function readTarget(
  input: unknown,
): { groupId: string; ref: VersionRef; uploads: BlogImage[] } | null {
  if (typeof input !== "object" || input === null) return null;
  const { groupId, version, uploads } = input as Record<string, unknown>;
  const ref = readVersionRef(version);
  const images = readUploads(uploads);
  return typeof groupId === "string" && ref && images ? { groupId, ref, uploads: images } : null;
}

/**
 * "Publier": puts the chosen versions online, their photos first (from the studio's disk to the
 * site's bucket). With unsaved changes the editor sends its draft: it is checked (each chosen
 * version needs a title, a description and some text), saved, then published; otherwise it sends
 * the versions as it loaded them. Afterwards, photos left unsaved on the studio for a week go.
 */
export async function publishBlogPostAction(input: unknown): Promise<BlogEditorResult> {
  if (typeof input !== "object" || input === null) return UNREADABLE;
  const { draft, groupId, versions, locales, uploads } = input as Record<string, unknown>;
  const chosen = readLocales(locales);
  const images = readUploads(uploads);
  if (!chosen || !images) return UNREADABLE;
  return runBlogAction("Publication", async (pool) => {
    let id: string;
    let refs: VersionRef[];
    if (draft !== undefined) {
      const checked = checkBlogDraft(draft);
      if (!checked.ok) return checked;
      const problems = draftPublishProblems(checked.draft, chosen);
      if (problems) return { ok: false, errors: problems };
      const saved = await saveBlogPostDraft(pool, checked.draft);
      if (!saved.ok) return saved;
      id = saved.groupId;
      refs = saved.versions;
    } else {
      const read = Array.isArray(versions) ? versions.map(readVersionRef) : [null];
      if (typeof groupId !== "string" || read.some((ref) => !ref)) return UNREADABLE;
      id = groupId;
      refs = read as VersionRef[];
    }
    const targets = refs.filter((ref) => chosen.includes(ref.locale));
    if (targets.length !== chosen.length) return UNREADABLE;
    const store = localImageStore();
    const published = await publishBlogVersions(pool, id, targets, onlineImages({ store }));
    const result = await withPost(pool, id, published, images);
    if (published.ok) await sweepLocalImages(pool, store);
    return result;
  });
}

/** "Dépublier": the version leaves its site and becomes a draft again. */
export async function unpublishBlogVersionAction(input: unknown): Promise<BlogEditorResult> {
  const target = readTarget(input);
  if (!target) return UNREADABLE;
  return runBlogAction("Dépublication", async (pool) =>
    withPost(
      pool,
      target.groupId,
      await unpublishBlogVersion(pool, target.groupId, target.ref),
      target.uploads,
    ),
  );
}

/** "Annuler les modifications": an online version drops the changes saved since. */
export async function discardBlogChangesAction(input: unknown): Promise<BlogEditorResult> {
  const target = readTarget(input);
  if (!target) return UNREADABLE;
  return runBlogAction("Annulation", async (pool) =>
    withPost(
      pool,
      target.groupId,
      await discardBlogChanges(pool, target.groupId, target.ref),
      target.uploads,
    ),
  );
}

/** "Supprimer cette version": a draft version and the images only it used. */
export async function deleteBlogVersionAction(input: unknown): Promise<BlogEditorResult> {
  const target = readTarget(input);
  if (!target) return UNREADABLE;
  return runBlogAction("Suppression", async (pool) =>
    withPost(
      pool,
      target.groupId,
      await deleteBlogVersion(pool, target.groupId, target.ref, removeBlogImages),
      target.uploads,
    ),
  );
}

/** "Supprimer l’article": refused while a version is online. */
export async function deleteBlogPostAction(input: unknown): Promise<BlogEditorResult> {
  const { groupId, uploads } =
    typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const images = readUploads(uploads);
  if (typeof groupId !== "string" || !images) return UNREADABLE;
  return runBlogAction("Suppression", async (pool) =>
    withPost(pool, groupId, await deleteBlogPost(pool, groupId, removeBlogImages), images),
  );
}
