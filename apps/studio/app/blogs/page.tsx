import Link from "next/link";
import { BlogFilters } from "../../components/blog/blog-filters";
import { BlogPagination } from "../../components/blog/blog-pagination";
import { BlogPostList } from "../../components/blog/blog-post-list";
import { BlogDatabaseMissing, Notice } from "../../components/blog/notice";
import { Breadcrumb } from "../../components/ui/breadcrumb";
import { buttonClass } from "../../components/ui/button";
import { getBlogPool } from "../../lib/blog/db";
import { blogListHref, hasBlogFilter, parseBlogFilter } from "../../lib/blog/filter";
import { listBlogPosts, type BlogPostPage } from "../../lib/blog/posts";
import { articleCount } from "../../lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Blogs — VipGroup Studio" };

export default async function BlogsPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const filter = parseBlogFilter(await props.searchParams);
  const pool = getBlogPool();
  let result: BlogPostPage | undefined;
  let error: string | undefined;
  if (pool) {
    try {
      result = await listBlogPosts(pool, filter);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }
  }

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Breadcrumb items={[{ label: "Studio", href: "/" }, { label: "Blogs" }]} />
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Blogs</h1>
        <div className="flex items-center gap-4">
          {result && (
            <p className="font-mono text-sm text-muted-foreground">{articleCount(result.total)}</p>
          )}
          {pool && (
            <Link
              href={filter.site ? `/blogs/new?site=${filter.site}` : "/blogs/new"}
              className={buttonClass.primary}
            >
              Nouvel article
            </Link>
          )}
        </div>
      </div>

      {!pool ? (
        <BlogDatabaseMissing />
      ) : error ? (
        <Notice>Impossible de lire les articles : {error}</Notice>
      ) : (
        <>
          <BlogFilters filter={filter} />
          {result && result.posts.length > 0 ? (
            <BlogPostList posts={result.posts} />
          ) : result && result.total > 0 ? (
            <Notice>
              Cette page est vide.{" "}
              <Link href={blogListHref(filter, { page: 1 })} className="text-foreground underline">
                Revenir à la première page
              </Link>
            </Notice>
          ) : hasBlogFilter(filter) ? (
            <Notice>
              Aucun article pour ces filtres.{" "}
              <Link
                href={blogListHref(filter, {
                  site: undefined,
                  status: undefined,
                  source: undefined,
                })}
                className="text-foreground underline"
              >
                Effacer les filtres
              </Link>
            </Notice>
          ) : (
            <Notice>Aucun article pour l’instant.</Notice>
          )}
          {result && <BlogPagination filter={filter} total={result.total} />}
        </>
      )}
    </main>
  );
}
