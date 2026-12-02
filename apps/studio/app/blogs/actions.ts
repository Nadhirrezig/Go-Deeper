"use server";

import { getBlogPool } from "../../lib/blog/db";
import { checkBlogDraft, type SaveBlogResult } from "../../lib/blog/draft";
import { saveBlogPostDraft } from "../../lib/blog/editor";

/**
 * "Enregistrer le brouillon": checks the draft again (it comes from the browser), then saves it.
 * Problems come back as French messages, not exceptions.
 */
export async function saveBlogDraftAction(input: unknown): Promise<SaveBlogResult> {
  const checked = checkBlogDraft(input);
  if (!checked.ok) return checked;
  const pool = getBlogPool();
  if (!pool) {
    return {
      ok: false,
      errors: { form: "BLOG_DATABASE_URL n’est pas configuré : ajoutez-le au fichier .env." },
    };
  }
  try {
    return await saveBlogPostDraft(pool, checked.draft);
  } catch (error) {
    console.error("[studio] blog save:", error);
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, errors: { form: `Enregistrement impossible : ${message}` } };
  }
}
