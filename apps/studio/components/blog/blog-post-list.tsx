import { BLOG_SITE_NAMES } from "@vipgroup/shared";
import Link from "next/link";
import { BLOG_SOURCE_LABELS, BLOG_STATUS_LABELS } from "../../lib/blog/filter";
import type { BlogPostSummary } from "../../lib/blog/posts";
import { formatDate } from "../../lib/format";

/** The posts of one page: title, site, source, date, and each language version's status. */
export function BlogPostList({ posts }: { posts: BlogPostSummary[] }) {
  return (
    <ul className="glass divide-y divide-zinc-900/10 overflow-hidden rounded-2xl">
      {posts.map((post) => (
        <li
          key={post.groupId}
          className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 flex-col gap-1">
            <Link
              href={`/blogs/${post.groupId}`}
              lang={post.versions[0]?.locale}
              className="truncate rounded font-medium hover:underline"
            >
              {post.title}
            </Link>
            <p className="text-sm text-muted-foreground">
              {BLOG_SITE_NAMES[post.site]} · {BLOG_SOURCE_LABELS[post.source]} ·{" "}
              {formatDate(post.date)}
            </p>
          </div>
          <ul aria-label="Versions" className="flex shrink-0 flex-wrap gap-2">
            {post.versions.map((version) => (
              <li
                key={version.id}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/70 px-2.5 py-1 text-xs font-medium ring-1 ring-zinc-900/10"
              >
                <span
                  aria-hidden="true"
                  className={
                    "size-2 rounded-full " +
                    (version.status === "published" ? "bg-emerald-600" : "bg-amber-500")
                  }
                />
                {version.locale.toUpperCase()} · {BLOG_STATUS_LABELS[version.status]}
                {version.pending && " · modifié"}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
