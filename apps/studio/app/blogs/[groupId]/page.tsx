import { notFound } from "next/navigation";
import { BlogEditor, type EditorPost } from "../../../components/blog/blog-editor";
import { BlogDatabaseMissing, Notice } from "../../../components/blog/notice";
import { Breadcrumb } from "../../../components/ui/breadcrumb";
import { getBlogPool } from "../../../lib/blog/db";
import { getBlogPostGroup, type BlogPostGroup } from "../../../lib/blog/editor";
import { textToHtml } from "../../../lib/blog/html";
import { coverToStudio, toStudioImages } from "../../../lib/blog/images";
import { saveBlogDraftAction, translateBlogVersionAction } from "../actions";
import { translateConfigFromEnv } from "../../../lib/blog/translate";

export const dynamic = "force-dynamic";

/**
 * What the editor opens: n8n's plain-text content becomes paragraphs, and images are read from the
 * site's bucket through the studio (/blog-media/…). The cover is the first version's that has one.
 */
function toEditorPost(group: BlogPostGroup): EditorPost {
  const first = [...group.versions].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  return {
    groupId: group.groupId,
    site: group.site,
    source: first?.source,
    coverImage: coverToStudio(
      group.versions.find((version) => version.coverImage)?.coverImage ?? null,
      group.site,
    ),
    versions: Object.fromEntries(
      group.versions.map((version) => [
        version.locale,
        {
          id: version.id,
          updatedAt: version.updatedAt,
          locale: version.locale,
          published: version.status === "published",
          title: version.title,
          slug: version.slug,
          description: version.description,
          labels: version.labels,
          date: version.date,
          content: toStudioImages(
            version.contentFormat === "text" ? textToHtml(version.content) : version.content,
            group.site,
          ),
        },
      ]),
    ),
  };
}

export async function generateMetadata(props: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await props.params;
  const pool = getBlogPool();
  const group = pool ? await getBlogPostGroup(pool, groupId).catch(() => null) : null;
  return { title: `${group?.versions[0]?.title ?? "Article"} — VipGroup Studio` };
}

export default async function BlogPostPage(props: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await props.params;
  const pool = getBlogPool();
  let group: BlogPostGroup | null = null;
  let error: string | undefined;
  if (pool) {
    try {
      group = await getBlogPostGroup(pool, groupId);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }
    if (!group && !error) notFound();
  }

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Breadcrumb
        items={[
          { label: "Studio", href: "/" },
          { label: "Blogs", href: "/blogs" },
          { label: group?.versions[0]?.title ?? "Article" },
        ]}
      />
      {!pool ? (
        <BlogDatabaseMissing />
      ) : error || !group ? (
        <Notice>Impossible de lire l’article : {error}</Notice>
      ) : (
        <BlogEditor
          post={toEditorPost(group)}
          save={saveBlogDraftAction}
          translate={translateConfigFromEnv() ? translateBlogVersionAction : undefined}
        />
      )}
    </main>
  );
}
