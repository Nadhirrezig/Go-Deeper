import { isBlogSite } from "@vipgroup/shared";
import { BlogEditor } from "../../../components/blog/blog-editor";
import { BlogDatabaseMissing } from "../../../components/blog/notice";
import { Breadcrumb } from "../../../components/ui/breadcrumb";
import { getBlogPool } from "../../../lib/blog/db";
import { saveBlogDraftAction, translateBlogVersionAction } from "../actions";
import { blogEditorActions } from "../editor-actions";
import { translateConfigFromEnv } from "../../../lib/blog/translate";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nouvel article — VipGroup Studio" };

/** A new post; `?site=` (from the list's site filter) picks the site first. */
export default async function NewBlogPostPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { site } = await props.searchParams;
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-8">
      {/* The editor shows its own breadcrumb: it follows the post's title. */}
      {getBlogPool() ? (
        <BlogEditor
          post={{ site: isBlogSite(site) ? site : "vipvisa", versions: {} }}
          save={saveBlogDraftAction}
          actions={blogEditorActions}
          translate={translateConfigFromEnv() ? translateBlogVersionAction : undefined}
        />
      ) : (
        <>
          <Breadcrumb
            items={[
              { label: "Studio", href: "/" },
              { label: "Blogs", href: "/blogs" },
              { label: "Nouvel article" },
            ]}
          />
          <BlogDatabaseMissing />
        </>
      )}
    </main>
  );
}
