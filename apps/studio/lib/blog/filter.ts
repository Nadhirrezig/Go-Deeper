import { isBlogSite, isBlogSource, isBlogStatus } from "@vipgroup/shared";
import type { BlogSite, BlogSource, BlogStatus } from "@vipgroup/shared";

/** The list's filters and page, as the address of /blogs carries them. */
export interface BlogListFilter {
  site?: BlogSite;
  /** A post matches when one of its versions has this status. */
  status?: BlogStatus;
  /** Who wrote the post's first version. */
  source?: BlogSource;
  page: number;
}

export const BLOG_PAGE_SIZE = 50;

type SearchParams = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Reads the filters from the address; unknown values are ignored (= no filter). */
export function parseBlogFilter(params: SearchParams): BlogListFilter {
  const site = first(params.site);
  const status = first(params.status);
  const source = first(params.source);
  const page = Number(first(params.page));
  return {
    site: isBlogSite(site) ? site : undefined,
    status: isBlogStatus(status) ? status : undefined,
    source: isBlogSource(source) ? source : undefined,
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/**
 * The address of the list with `change` applied. Changing a filter goes back to page 1; a value
 * of undefined removes that filter.
 */
export function blogListHref(filter: BlogListFilter, change: Partial<BlogListFilter>): string {
  const next = { ...filter, ...change };
  if (!("page" in change)) next.page = 1;
  const query = new URLSearchParams();
  if (next.site) query.set("site", next.site);
  if (next.status) query.set("status", next.status);
  if (next.source) query.set("source", next.source);
  if (next.page > 1) query.set("page", String(next.page));
  const search = query.toString();
  return search ? `/blogs?${search}` : "/blogs";
}

export const hasBlogFilter = (filter: BlogListFilter) =>
  Boolean(filter.site || filter.status || filter.source);

export const BLOG_STATUS_LABELS: Record<BlogStatus, string> = {
  draft: "Brouillon",
  published: "En ligne",
};

export const BLOG_SOURCE_LABELS: Record<BlogSource, string> = {
  n8n: "n8n",
  studio: "Studio",
};
