import { notFound } from "next/navigation";
import { BlogEditor } from "../../../components/blog/blog-editor";
import { BlogDatabaseMissing, Notice } from "../../../components/blog/notice";
import { Breadcrumb } from "../../../components/ui/breadcrumb";
import { getBlogPool } from "../../../lib/blog/db";
import { getBlogPostGroup, type BlogPostGroup } from "../../../lib/blog/editor";
import { toEditorPost } from "../../../lib/blog/editor-view";
import { findBlogTemplate } from "../../../lib/blog/templates";
import { saveBlogDraftAction, translateBlogVersionAction } from "../actions";
import { blogEditorActions } from "../editor-actions";
import { translateConfigFromEnv } from "../../../lib/blog/translate";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await props.params;
  const pool = getBlogPool();
  const group = pool ? await getBlogPostGroup(pool, groupId).catch(() => null) : null;
  return { title: `${group?.versions[0]?.title ?? "Article"} — VipGroup Studio` };
}

/**
 * A post in the editor. `?modele=` names the template it was started from (the editor puts it in
 * the address at the first save): a version nobody wrote in yet comes back from it (D4).
 */
export default async function BlogPostPage(props: {
  params: Promise<{ groupId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { groupId } = await props.params;
  const template = findBlogTemplate((await props.searchParams).modele);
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
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-8">
      {/* The editor shows its own breadcrumb: it follows the post's title. */}
      {(!pool || error || !group) && (
        <Breadcrumb
          items={[
            { label: "Studio", href: "/" },
            { label: "Blogs", href: "/blogs" },
            { label: "Article" },
          ]}
        />
      )}
      {!pool ? (
        <BlogDatabaseMissing />
      ) : error || !group ? (
        <Notice>Impossible de lire l’article : {error}</Notice>
      ) : (
        <BlogEditor
          post={toEditorPost(group)}
          template={template}
          save={saveBlogDraftAction}
          actions={blogEditorActions}
          translate={translateConfigFromEnv() ? translateBlogVersionAction : undefined}
        />
      )}
    </main>
  );
}
