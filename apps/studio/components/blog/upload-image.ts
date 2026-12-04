import type { BlogSite } from "@vipgroup/shared";
import { checkImageFile } from "../../lib/blog/images";

export type UploadImageResult = { ok: true; src: string } | { ok: false; error: string };
export type UploadImage = (site: BlogSite, file: File) => Promise<UploadImageResult>;

/** Sends one image to the studio (app/api/blog-images), checked here first for a quick answer. */
export const uploadImageRequest: UploadImage = async (site, file) => {
  const refused = checkImageFile(file);
  if (refused) return { ok: false, error: refused };
  const form = new FormData();
  form.set("site", site);
  form.set("file", file);
  try {
    const response = await fetch("/api/blog-images", { method: "POST", body: form });
    const answer = (await response.json()) as { ok?: boolean; src?: string; error?: string };
    if (answer.ok && answer.src) return { ok: true, src: answer.src };
    return { ok: false, error: answer.error ?? "Envoi impossible : réessayez." };
  } catch {
    return { ok: false, error: "Envoi impossible : le studio ne répond pas." };
  }
};
