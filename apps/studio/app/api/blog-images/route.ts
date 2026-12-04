import { isBlogSite } from "@vipgroup/shared";
import { BlogImageError, uploadBlogImage } from "../../../lib/blog/image-upload";

/**
 * Upload of one blog image (form fields `site` and `file`), from the editor. A route handler, not a
 * Server Action: Server Actions refuse bodies over 1 MB, and photos are bigger. Answers
 * { ok: true, src, width, height } or { ok: false, error } with a French message.
 */
export async function POST(request: Request): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ ok: false, error: "Envoi illisible : réessayez." }, { status: 400 });
  }
  const site = form.get("site");
  const file = form.get("file");
  if (!isBlogSite(site) || !(file instanceof File)) {
    return Response.json({ ok: false, error: "Envoi illisible : réessayez." }, { status: 400 });
  }
  try {
    const image = await uploadBlogImage(site, file);
    return Response.json({ ok: true, ...image });
  } catch (error) {
    if (error instanceof BlogImageError) {
      return Response.json({ ok: false, error: error.message }, { status: 422 });
    }
    console.error("[studio] blog image upload:", error);
    return Response.json(
      { ok: false, error: "Envoi impossible : erreur inattendue du studio." },
      { status: 500 },
    );
  }
}
