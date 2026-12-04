"use server";

import { getBlogPool } from "../../lib/blog/db";
import { checkBlogDraft, type SaveBlogResult } from "../../lib/blog/draft";
import { saveBlogPostDraft } from "../../lib/blog/editor";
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

/**
 * "Traduire depuis la version …": asks the n8n workflow for a translation. Nothing is saved: the
 * editor fills the other version with it for the team to reread.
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
