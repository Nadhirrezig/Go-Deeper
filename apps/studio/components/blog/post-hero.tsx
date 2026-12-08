import type { ReactNode } from "react";

/**
 * A post's cover as a hero (D3): the photo across the top of the post, darkened towards the bottom,
 * with the labels, the title, the date and the reading time on it; without a photo, the same
 * header on the page. The editor and the preview show it alike (globals.css, `.post-hero`). No
 * hooks: the preview renders it on the server.
 */
export function PostHero({
  cover,
  coverAlt = "",
  labels,
  title,
  meta,
  children,
}: {
  cover: string | null;
  /** The preview's photo is decorative (alt=""); the editor names it. */
  coverAlt?: string;
  labels: string[];
  /** The preview's <h1>, or the editor's title field. */
  title: ReactNode;
  /** "3 déc. 2026 · 4 min de lecture". */
  meta: string;
  /** The editor's controls for the photo. */
  children?: ReactNode;
}) {
  return (
    <header className="post-hero" data-cover={cover ? "" : undefined}>
      {cover && (
        // eslint-disable-next-line @next/next/no-img-element -- the post's own cover, read through the studio
        <img className="post-hero-photo" src={cover} alt={coverAlt} />
      )}
      {children}
      <div className="post-hero-text">
        {labels.length > 0 && (
          <ul className="post-hero-labels" aria-label="Étiquettes de l’article">
            {labels.map((label, index) => (
              <li key={`${index}-${label}`}>{label}</li>
            ))}
          </ul>
        )}
        {title}
        {meta && <p className="post-hero-meta">{meta}</p>}
      </div>
    </header>
  );
}
