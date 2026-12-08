import { Node, type AnyExtension } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import type { DOMOutputSpec, Node as ProseMirrorNode, Schema } from "@tiptap/pm/model";
import { Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { IMAGE_TEXT, PHOTOS, isPhotoSide } from "./block-markup";

/**
 * The editor's layout blocks (D2) as Tiptap nodes: their HTML (block-markup.ts) and how it is read
 * back. No React here: the editor adds the views (components/blog/block-views.tsx); tests use these.
 */

/** A photo of a block: its address (null until added), its description and its caption. */
export interface BlockPhoto {
  src: string | null;
  alt: string;
  caption: string;
}

export const emptyPhoto = (): BlockPhoto => ({ src: null, alt: "", caption: "" });

function readPhoto(value: unknown): BlockPhoto {
  const photo = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  return {
    src: typeof photo.src === "string" && photo.src ? photo.src : null,
    alt: typeof photo.alt === "string" ? photo.alt : "",
    caption: typeof photo.caption === "string" ? photo.caption : "",
  };
}

/** The two photos of a "Deux photos" block, whatever its attributes hold. */
export function photosOf(node: ProseMirrorNode): [BlockPhoto, BlockPhoto] {
  const photos: unknown[] = Array.isArray(node.attrs.photos) ? node.attrs.photos : [];
  return [readPhoto(photos[0]), readPhoto(photos[1])];
}

const childrenOf = (element: HTMLElement, tag: string): HTMLElement[] =>
  [...element.children].filter(
    (child): child is HTMLElement => child.tagName === tag.toUpperCase(),
  );

/** The photo held by a block's <figure> (an empty one when there is none). */
function photoIn(figure: HTMLElement | undefined): BlockPhoto {
  const image = figure?.querySelector("img");
  return {
    src: image?.getAttribute("src") || null,
    alt: image?.getAttribute("alt") ?? "",
    caption: figure?.querySelector("figcaption")?.textContent?.trim() ?? "",
  };
}

function figure(photo: BlockPhoto): DOMOutputSpec {
  const parts: DOMOutputSpec[] = [];
  if (photo.src) parts.push(["img", { src: photo.src, alt: photo.alt }]);
  if (photo.caption.trim()) parts.push(["figcaption", {}, photo.caption.trim()]);
  return ["figure", {}, ...parts];
}

/**
 * The post: its usual blocks (paragraphs, titles, lists, images…) and the layout blocks, which
 * stay at the top level: never inside a list, a quote or another block.
 */
export const BlogDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "(block | layout)+",
});

/** "Image + texte": a text (titles, paragraphs, lists…) beside a photo, on its left or right. */
export const ImageTextNode = Node.create({
  name: "imageText",
  group: "layout",
  content:
    "(paragraph | heading | bulletList | orderedList | blockquote | codeBlock | horizontalRule)+",
  defining: true,
  isolating: true,
  addAttributes() {
    return {
      side: {
        default: "left",
        rendered: false,
        parseHTML: (element: HTMLElement) => {
          const side = element.getAttribute("data-side");
          return isPhotoSide(side) ? side : "left";
        },
      },
      src: {
        default: null,
        rendered: false,
        parseHTML: (element: HTMLElement) => photoIn(childrenOf(element, "figure")[0]).src,
      },
      alt: {
        default: "",
        rendered: false,
        parseHTML: (element: HTMLElement) => photoIn(childrenOf(element, "figure")[0]).alt,
      },
    };
  },
  parseHTML() {
    return [
      {
        tag: `div[data-block="${IMAGE_TEXT}"]`,
        // The text is the block's <div>; its <figure> is read by the attributes above.
        contentElement: (element: HTMLElement) =>
          childrenOf(element, "div")[0] ?? element.ownerDocument.createElement("div"),
      },
    ];
  },
  renderHTML({ node }) {
    return [
      "div",
      {
        "data-block": IMAGE_TEXT,
        "data-side": isPhotoSide(node.attrs.side) ? node.attrs.side : "left",
      },
      ["div", 0],
      figure({ src: node.attrs.src ?? null, alt: node.attrs.alt ?? "", caption: "" }),
    ];
  },
});

/** "Deux photos": two photos side by side, each with an optional caption. */
export const PhotosNode = Node.create({
  name: "photos",
  group: "layout",
  atom: true,
  addAttributes() {
    return {
      photos: {
        default: [emptyPhoto(), emptyPhoto()],
        rendered: false,
        parseHTML: (element: HTMLElement) => {
          const figures = childrenOf(element, "figure");
          return [photoIn(figures[0]), photoIn(figures[1])];
        },
      },
    };
  },
  parseHTML() {
    return [{ tag: `div[data-block="${PHOTOS}"]` }];
  },
  renderHTML({ node }) {
    return ["div", { "data-block": PHOTOS }, ...photosOf(node).map(figure)];
  },
});

/**
 * The extensions that make the editor's content: StarterKit (titles from h2: the page's h1 is the
 * post's title; links stay editable), uploaded images between paragraphs (never pasted data), and
 * the layout blocks (the editor passes them with their views).
 */
export function blogContentExtensions(
  blocks: { imageText: AnyExtension; photos: AnyExtension } = {
    imageText: ImageTextNode,
    photos: PhotosNode,
  },
): AnyExtension[] {
  return [
    StarterKit.configure({
      document: false,
      heading: { levels: [2, 3] },
      link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
    }),
    BlogDocument,
    Image.configure({ inline: false, allowBase64: false }),
    blocks.imageText,
    blocks.photos,
  ];
}

export type LayoutKind = "imageText" | "photos";

/** A new layout block, waiting for its text and its photos. */
export function newLayoutBlock(schema: Schema, kind: LayoutKind): ProseMirrorNode {
  const paragraph = schema.nodes.paragraph!;
  return kind === "imageText"
    ? schema.nodes.imageText!.create({ side: "left" }, paragraph.create())
    : schema.nodes.photos!.create({ photos: [emptyPhoto(), emptyPhoto()] });
}

/**
 * Puts a layout block between the post's top-level blocks: in place of the empty paragraph that
 * holds the cursor, else after the block that holds it (never inside a list, a quote or another
 * block). The cursor then goes into the new block's text; after a block without text, into the
 * paragraph that follows it (added when there is none).
 */
export function insertLayoutBlock(state: EditorState, block: ProseMirrorNode): Transaction {
  const { selection, schema } = state;
  const { $from } = selection;
  let from = selection.to;
  let to = selection.to;
  if ($from.depth > 0) {
    const top = $from.node(1);
    to = $from.after(1);
    from = top.type.name === "paragraph" && top.content.size === 0 ? $from.before(1) : to;
  }
  const tr = state.tr.replaceWith(from, to, block);
  if (block.isAtom) {
    const after = from + block.nodeSize;
    const paragraph = schema.nodes.paragraph!;
    if (tr.doc.resolve(after).nodeAfter?.type !== paragraph) tr.insert(after, paragraph.create());
    tr.setSelection(TextSelection.create(tr.doc, after + 1));
  } else {
    const inside = tr.doc.resolve(from + 1);
    tr.setSelection(Selection.findFrom(inside, 1, true) ?? Selection.near(inside));
  }
  return tr.scrollIntoView();
}

/** Where an image goes for a position: there, or after the layout block holding it. */
export function imagePosition(state: EditorState, position: number): number {
  const $position = state.doc.resolve(position);
  for (let depth = $position.depth; depth > 0; depth -= 1) {
    if ($position.node(depth).type.isInGroup("layout")) return $position.after(depth);
  }
  return position;
}
