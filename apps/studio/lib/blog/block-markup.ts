/**
 * The layout blocks of a post's HTML (D2), as the editor writes them, the studio keeps them and
 * the sites will show them:
 *
 *   <div data-block="image-text" data-side="left">     a photo beside a text ("left" or "right")
 *     <div><h2>…</h2><p>…</p></div>                     the text comes first: phones, and sites that
 *     <figure><img src="…" alt="…"></figure>             do not know the blocks yet, show it first
 *   </div>
 *
 *   <div data-block="photos">                           two photos side by side
 *     <figure><img src="…" alt="…"><figcaption>…</figcaption></figure>
 *     <figure><img src="…" alt="…"></figure>
 *   </div>
 *
 * A photo not added yet is a <figure> without an image; a post waiting for one cannot be published.
 * No module imports here: the sanitizer, the translation and the editor all read these rules.
 */

export const IMAGE_TEXT = "image-text";
export const PHOTOS = "photos";

export const PHOTO_SIDES = ["left", "right"] as const;
export type PhotoSide = (typeof PHOTO_SIDES)[number];

export const isPhotoSide = (value: unknown): value is PhotoSide =>
  PHOTO_SIDES.includes(value as PhotoSide);

/**
 * The attributes a block's <div> keeps when the HTML is cleaned: a known block with a valid side,
 * else none (a plain <div>, like the text of an "Image + texte").
 */
export function blockAttributes(attributes: Record<string, string>): Record<string, string> {
  const block = attributes["data-block"];
  if (block === IMAGE_TEXT) {
    const side = attributes["data-side"];
    return { "data-block": IMAGE_TEXT, "data-side": isPhotoSide(side) ? side : "left" };
  }
  if (block === PHOTOS) return { "data-block": PHOTOS };
  return {};
}

const FIGURE = /<figure\b[^>]*>([\s\S]*?)<\/figure>/gi;

/** How many photo places of the layout blocks still wait for their photo. */
export function emptyPhotoSlots(html: string): number {
  let empty = 0;
  for (const [, inside] of html.matchAll(FIGURE)) if (!/<img\b/i.test(inside ?? "")) empty += 1;
  return empty;
}
