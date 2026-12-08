import { BLOG_SITE_NAMES } from "@vipgroup/shared";
import type { BlogSite } from "@vipgroup/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { BLANK_TEMPLATE, BLOG_TEMPLATES, type BlogTemplateId } from "../../lib/blog/templates";
import { Breadcrumb } from "../ui/breadcrumb";
import { line, picture } from "./drawings";

/**
 * « Nouvel article » (D4): the starting templates as cards, each with a drawing of the post it
 * makes, and « Page blanche ». A card opens the editor with the template (`?modele=`). No hooks:
 * the page renders it on the server.
 */

/** A post page in a drawing: its cover (title on the photo), its lead, then `body`. */
const page = (body: ReactNode) => (
  <svg viewBox="0 0 120 160" className="h-full w-auto" aria-hidden="true">
    <rect
      x={0.5}
      y={0.5}
      width={119}
      height={159}
      rx={7}
      fill="white"
      stroke="currentColor"
      strokeOpacity={0.15}
    />
    <path d="M0.5 7.5a7 7 0 0 1 7-7h105a7 7 0 0 1 7 7V46H0.5Z" fill="#27272a" />
    <rect x={8} y={14} width={18} height={4} rx={2} fill="white" fillOpacity={0.35} />
    <rect x={8} y={24} width={78} height={6} rx={3} fill="white" fillOpacity={0.9} />
    <rect x={8} y={33} width={52} height={6} rx={3} fill="white" fillOpacity={0.9} />
    <g fillOpacity={0.35}>
      {line(8, 53, 100)}
      {line(8, 58, 74)}
    </g>
    <g fillOpacity={0.6}>{body}</g>
  </svg>
);

const heading = (y: number, width: number) => line(8, y, width, 5);
const bullets = (y: number, widths: number[]) => (
  <>
    {widths.map((width, i) => (
      <g key={i}>
        <circle cx={10} cy={y + i * 7 + 1.5} r={1.8} fill="currentColor" />
        {line(15, y + i * 7, width)}
      </g>
    ))}
  </>
);
/** An "Image + texte" block: the photo on the left or the right of three lines. */
const imageText = (y: number, side: "left" | "right") => {
  const photo = side === "left" ? 8 : 64;
  const text = side === "left" ? 62 : 8;
  return (
    <>
      {picture(photo, y, 48, 26)}
      {line(text, y + 6, 50)}
      {line(text, y + 12, 44)}
      {line(text, y + 18, 48)}
    </>
  );
};
const twoPhotos = (y: number) => (
  <>
    {picture(8, y, 50, 22)}
    {picture(62, y, 50, 22)}
  </>
);

const DRAWINGS: Record<BlogTemplateId, ReactNode> = {
  "guide-visa": page(
    <>
      {heading(67, 58)}
      {line(8, 76, 100)}
      {line(8, 81, 82)}
      {heading(90, 66)}
      {bullets(99, [70, 58, 64])}
      {heading(123, 50)}
      {imageText(131, "right")}
    </>,
  ),
  "recit-de-voyage": page(
    <>
      {heading(67, 52)}
      {imageText(76, "left")}
      {imageText(106, "right")}
      {twoPhotos(136)}
    </>,
  ),
  evenement: page(
    <>
      {heading(67, 48)}
      {bullets(76, [72, 60, 66])}
      {imageText(98, "right")}
      {heading(129, 40)}
      {twoPhotos(137)}
    </>,
  ),
};

/** An empty page: a place for the cover, and "+". */
const BLANK_DRAWING = (
  <svg viewBox="0 0 120 160" className="h-full w-auto" aria-hidden="true">
    <rect
      x={0.5}
      y={0.5}
      width={119}
      height={159}
      rx={7}
      fill="white"
      stroke="currentColor"
      strokeOpacity={0.15}
    />
    <rect
      x={6.5}
      y={6.5}
      width={107}
      height={40}
      rx={4}
      fill="none"
      stroke="currentColor"
      strokeOpacity={0.3}
      strokeDasharray="4 3"
    />
    <path
      d="M60 92v20M50 102h20"
      stroke="currentColor"
      strokeOpacity={0.45}
      strokeWidth={3}
      strokeLinecap="round"
    />
  </svg>
);

function TemplateCard({
  id,
  href,
  name,
  summary,
  site,
  drawing,
}: {
  id: string;
  href: string;
  name: string;
  summary: string;
  site: string;
  drawing: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-summary ${id}-site`}
      className="glass group flex h-full flex-col gap-3 rounded-2xl p-3 transition hover:-translate-y-0.5 hover:bg-white/80"
    >
      <span className="flex h-44 items-center justify-center rounded-xl bg-zinc-900/[0.04] py-3 text-zinc-500 ring-1 ring-zinc-900/5 transition group-hover:bg-zinc-900/[0.06]">
        {drawing}
      </span>
      <span className="flex flex-col gap-1 px-1">
        <span id={`${id}-name`} className="font-semibold">
          {name}
        </span>
        <span id={`${id}-summary`} className="text-sm text-muted-foreground">
          {summary}
        </span>
      </span>
      <span className="mt-auto px-1 pb-1">
        <span
          id={`${id}-site`}
          className="inline-block rounded-full bg-zinc-900/5 px-2.5 py-1 text-xs font-medium text-zinc-700"
        >
          {site}
        </span>
      </span>
    </Link>
  );
}

/** The gallery; `site` is the list's site filter: « Page blanche » keeps it. */
export function TemplateGallery({ site }: { site?: BlogSite }) {
  const blank = site
    ? `/blogs/new?modele=${BLANK_TEMPLATE}&site=${site}`
    : `/blogs/new?modele=${BLANK_TEMPLATE}`;
  return (
    <>
      <Breadcrumb
        items={[
          { label: "Studio", href: "/" },
          { label: "Blogs", href: "/blogs" },
          { label: "Nouvel article" },
        ]}
      />
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Nouvel article</h1>
        <p className="max-w-3xl text-muted-foreground">
          Choisissez un point de départ. Un modèle place les titres, les listes et les photos, en
          français et en anglais ; des indications grises vous guident, elles disparaissent dès que
          vous écrivez et ne sont jamais enregistrées.
        </p>
      </div>
      <ul aria-label="Modèles" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {BLOG_TEMPLATES.map((template) => (
          <li key={template.id}>
            <TemplateCard
              id={template.id}
              href={`/blogs/new?modele=${template.id}`}
              name={template.name}
              summary={template.summary}
              site={`Pour ${BLOG_SITE_NAMES[template.site]}`}
              drawing={DRAWINGS[template.id]}
            />
          </li>
        ))}
        <li>
          <TemplateCard
            id={BLANK_TEMPLATE}
            href={blank}
            name="Page blanche"
            summary="Un article vide, à construire vous-même avec « + Ajouter »."
            site={site ? `Pour ${BLOG_SITE_NAMES[site]}` : "Site au choix"}
            drawing={BLANK_DRAWING}
          />
        </li>
      </ul>
    </>
  );
}
