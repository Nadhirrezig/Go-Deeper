import { isBlogSite } from "@vipgroup/shared";
import { readBlogImage } from "../../../../lib/blog/image-upload";

/**
 * A blog image as the studio shows it (/blog-media/<site>/<uuid>.webp): the studio's own copy while
 * no published version holds it, else the one in that site's bucket (the studio's R2 token). The
 * sites serve the same file at /api/r2/blog/<uuid>.webp.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ site: string; file: string }> },
): Promise<Response> {
  const { site, file } = await params;
  const id = file.endsWith(".webp") ? file.slice(0, -".webp".length) : "";
  if (!isBlogSite(site) || !id) return new Response("Introuvable", { status: 404 });
  try {
    const body = await readBlogImage(site, id);
    if (!body) return new Response("Introuvable", { status: 404 });
    return new Response(body, {
      headers: {
        "Content-Type": "image/webp",
        // An image never changes under its name.
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  } catch (error) {
    console.error("[studio] blog image read:", error);
    return new Response("Image indisponible", { status: 502 });
  }
}
