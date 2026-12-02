import Link from "next/link";
import { BLOG_PAGE_SIZE, blogListHref, type BlogListFilter } from "../../lib/blog/filter";
import { buttonClass } from "../ui/button";

/**
 * "Précédent · Page 2 sur 3 · Suivant". Nothing when everything fits on one page, nor past the
 * last page (the page itself offers to go back to the first one).
 */
export function BlogPagination({ filter, total }: { filter: BlogListFilter; total: number }) {
  const pages = Math.max(1, Math.ceil(total / BLOG_PAGE_SIZE));
  if (pages === 1 || filter.page > pages) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-4 text-sm">
      {filter.page > 1 ? (
        <Link
          href={blogListHref(filter, { page: filter.page - 1 })}
          className={buttonClass.secondary}
        >
          Précédent
        </Link>
      ) : (
        <span />
      )}
      <span className="text-muted-foreground">
        Page {filter.page} sur {pages}
      </span>
      {filter.page < pages ? (
        <Link
          href={blogListHref(filter, { page: filter.page + 1 })}
          className={buttonClass.secondary}
        >
          Suivant
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
