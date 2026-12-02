import { BLOG_SITE_NAMES, BLOG_SITES, BLOG_SOURCES, BLOG_STATUSES } from "@vipgroup/shared";
import Link from "next/link";
import {
  BLOG_SOURCE_LABELS,
  BLOG_STATUS_LABELS,
  blogListHref,
  type BlogListFilter,
} from "../../lib/blog/filter";

interface Chip {
  label: string;
  change: Partial<BlogListFilter>;
  active: boolean;
}

const chipClass = (active: boolean) =>
  "inline-flex h-8 items-center rounded-full px-3 text-sm transition " +
  (active ? "bg-zinc-900 text-white" : "glass hover:bg-white/80");

/** Site, status and source filters: links, so a filtered list can be reloaded or shared. */
export function BlogFilters({ filter }: { filter: BlogListFilter }) {
  const groups: { label: string; chips: Chip[] }[] = [
    {
      label: "Site",
      chips: [
        { label: "Tous", change: { site: undefined }, active: !filter.site },
        ...BLOG_SITES.map((site) => ({
          label: BLOG_SITE_NAMES[site],
          change: { site },
          active: filter.site === site,
        })),
      ],
    },
    {
      label: "Statut",
      chips: [
        { label: "Tous", change: { status: undefined }, active: !filter.status },
        ...BLOG_STATUSES.map((status) => ({
          label: BLOG_STATUS_LABELS[status],
          change: { status },
          active: filter.status === status,
        })),
      ],
    },
    {
      label: "Source",
      chips: [
        { label: "Toutes", change: { source: undefined }, active: !filter.source },
        ...BLOG_SOURCES.map((source) => ({
          label: BLOG_SOURCE_LABELS[source],
          change: { source },
          active: filter.source === source,
        })),
      ],
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      {groups.map((group) => (
        <div
          key={group.label}
          role="group"
          aria-label={group.label}
          className="flex flex-wrap items-center gap-2"
        >
          <span className="w-16 text-sm text-muted-foreground" aria-hidden="true">
            {group.label}
          </span>
          {group.chips.map((chip) => (
            <Link
              key={chip.label}
              href={blogListHref(filter, chip.change)}
              aria-current={chip.active ? "true" : undefined}
              className={chipClass(chip.active)}
            >
              {chip.label}
            </Link>
          ))}
        </div>
      ))}
    </div>
  );
}
