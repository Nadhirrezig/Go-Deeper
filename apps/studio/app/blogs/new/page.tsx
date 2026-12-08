import { isBlogSite } from "@vipgroup/shared";
import { BlogEditor } from "../../../components/blog/blog-editor";
import { BlogDatabaseMissing } from "../../../components/blog/notice";
import { TemplateGallery } from "../../../components/blog/template-gallery";
import { Breadcrumb } from "../../../components/ui/breadcrumb";
import { getBlogPool } from "../../../lib/blog/db";
import { BLANK_TEMPLATE, findBlogTemplate } from "../../../lib/blog/templates";
import { saveBlogDraftAction, translateBlogVersionAction } from "../actions";
import { blogEditorActions } from "../editor-actions";
import { translateConfigFromEnv } from "../../../lib/blog/translate";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nouvel article — VipGroup Studio" };

/**
 * A new post: first the gallery of starting templates (D4), then the editor, with the chosen
 * template (`?modele=<id>`, on its own site) or empty (`?modele=vierge`). `?site=` (from the list's
 * site filter) picks an empty post's site.
 */
export default async function NewBlogPostPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { site, modele } = await props.searchParams;
  const template = findBlogTemplate(modele);
  const chosen = isBlogSite(site) ? site : undefined;
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-8">
      {!getBlogPool() ? (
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
      ) : template || modele === BLANK_TEMPLATE ? (
        // The editor shows its own breadcrumb: it follows the post's title.
        <BlogEditor
          post={{ site: template?.site ?? chosen ?? "vipvisa", versions: {} }}
          template={template}
          save={saveBlogDraftAction}
          actions={blogEditorActions}
          translate={translateConfigFromEnv() ? translateBlogVersionAction : undefined}
        />
      ) : (
        <TemplateGallery site={chosen} />
      )}
    </main>
  );
}
