import { BLOG_SITE_NAMES, isBlogLocale } from "@vipgroup/shared";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BlogDatabaseMissing, Notice } from "../../../../../components/blog/notice";
import { Breadcrumb } from "../../../../../components/ui/breadcrumb";
import { getBlogPool } from "../../../../../lib/blog/db";
import { versionName } from "../../../../../lib/blog/draft";
import { getBlogPostGroup, type BlogPostGroup } from "../../../../../lib/blog/editor";
import { shownVersion } from "../../../../../lib/blog/editor-view";
import { cleanBlogHtml } from "../../../../../lib/blog/html";
import { coverToStudio, toStudioImages } from "../../../../../lib/blog/images";
import { formatDate } from "../../../../../lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Aperçu — VipGroup Studio" };

/**
 * A version as its site will show it once published: with the changes saved since it went
 * online, if any. Plain layout (the sites have their own); images read through the studio.
 */
export default async function BlogPreviewPage(props: {
  params: Promise<{ groupId: string; locale: string }>;
}) {
  const { groupId, locale } = await props.params;
  if (!isBlogLocale(locale)) notFound();
  const pool = getBlogPool();
  let group: BlogPostGroup | null = null;
  let error: string | undefined;
  if (pool) {
    try {
      group = await getBlogPostGroup(pool, groupId);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }
  }
  const version = group?.versions.find((candidate) => candidate.locale === locale);
  if (pool && !error && !version) notFound();

  const shown = version ? shownVersion(version) : null;
  const site = group?.site ?? "vipvisa";
  const cover = shown ? coverToStudio(shown.coverImage, site) : null;
  const state = !version
    ? ""
    : version.status === "draft"
      ? "Brouillon : pas encore sur le site."
      : shown?.hasPending
        ? "En ligne, avec des modifications pas encore publiées : voici ce que le site affichera après « Publier »."
        : "En ligne : voici ce que le site affiche.";

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Breadcrumb
        items={[
          { label: "Studio", href: "/" },
          { label: "Blogs", href: "/blogs" },
          { label: shown?.title || "Article", href: `/blogs/${groupId}` },
          { label: "Aperçu" },
        ]}
      />
      {!pool ? (
        <BlogDatabaseMissing />
      ) : error || !version || !shown ? (
        <Notice>Impossible de lire l’article : {error}</Notice>
      ) : (
        <>
          <p className="glass rounded-2xl p-4 text-sm">
            <strong className="font-semibold">
              Aperçu de {versionName(version.locale)} · {BLOG_SITE_NAMES[site]}.
            </strong>{" "}
            {state}{" "}
            <Link href={`/blogs/${groupId}`} className="underline">
              Retour à l’article
            </Link>
          </p>
          <article lang={version.locale} className="flex flex-col gap-5">
            {cover && (
              // eslint-disable-next-line @next/next/no-img-element -- a studio preview, not a page
              <img src={cover} alt="" className="aspect-video w-full rounded-2xl object-cover" />
            )}
            <h1 className="text-3xl font-semibold tracking-tight break-words">{shown.title}</h1>
            <p className="text-sm text-muted-foreground">
              {formatDate(shown.date)} · {shown.readTime}
            </p>
            {shown.description && <p className="text-lg">{shown.description}</p>}
            <div
              className="blog-editor-content blog-content-preview"
              // Cleaned again here: only the editor's tags and the site's own images.
              dangerouslySetInnerHTML={{
                __html: toStudioImages(cleanBlogHtml(shown.content), site),
              }}
            />
            {shown.labels.length > 0 && (
              <ul aria-label="Étiquettes" className="flex flex-wrap gap-2">
                {shown.labels.map((label) => (
                  <li
                    key={label}
                    className="rounded-full bg-white/70 px-3 py-1 text-xs ring-1 ring-zinc-900/10"
                  >
                    {label}
                  </li>
                ))}
              </ul>
            )}
          </article>
        </>
      )}
    </main>
  );
}
