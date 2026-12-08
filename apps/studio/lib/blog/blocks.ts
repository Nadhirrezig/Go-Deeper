import { Extension, Node, type AnyExtension } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import {
  Fragment,
  type DOMOutputSpec,
  type Node as ProseMirrorNode,
  type Schema,
  type Slice,
} from "@tiptap/pm/model";
import {
  NodeSelection,
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import { IMAGE_TEXT, PHOTOS, isPhotoSide } from "./block-markup";
import { HINT_ATTRIBUTE } from "./hints";

/**
 * The editor's layout blocks (D2) as Tiptap nodes: their HTML (block-markup.ts) and how it is read
 * back; how blocks are added and moved between the post's top-level blocks (D3). No React here:
 * the editor adds the views (components/blog/block-views.tsx); tests use these.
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
 * A starting template's hints (D4, hints.ts): a paragraph or a title may carry one
 * (`data-hint`), shown in grey while it is empty: the part gets the class "blog-hint" and
 * globals.css writes the hint. Typing hides it; a new line made from that part has none.
 */
export const TemplateHints = Extension.create({
  name: "templateHints",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          hint: {
            default: null,
            keepOnSplit: false,
            parseHTML: (element: HTMLElement) => element.getAttribute(HINT_ATTRIBUTE) || null,
            renderHTML: (attributes: Record<string, unknown>) =>
              typeof attributes.hint === "string" && attributes.hint
                ? { [HINT_ATTRIBUTE]: attributes.hint }
                : {},
          },
        },
      },
    ];
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("templateHints"),
        props: {
          decorations: ({ doc }) => {
            const empty: Decoration[] = [];
            doc.descendants((node, position) => {
              if (!node.isTextblock) return true;
              if (node.attrs.hint && node.content.size === 0) {
                empty.push(
                  Decoration.node(position, position + node.nodeSize, { class: "blog-hint" }),
                );
              }
              return false;
            });
            return DecorationSet.create(doc, empty);
          },
        },
      }),
    ];
  },
});

/**
 * The extensions that make the editor's content: StarterKit (titles from h2: the page's h1 is the
 * post's title; links stay editable), uploaded images between paragraphs (never pasted data), the
 * layout blocks (the editor passes them with their views), the block moves' keys and the
 * templates' hints.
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
    BlockMoves,
    TemplateHints,
  ];
}

export type LayoutKind = "imageText" | "photos";

/** The text blocks the "+" menu adds (D3). */
export type TextBlockKind =
  "paragraph" | "heading2" | "heading3" | "bulletList" | "orderedList" | "blockquote";

/** Every block the "+" menu adds, but images (they need their photo first). */
export type BlockKind = TextBlockKind | LayoutKind;

/** A new layout block, waiting for its text and its photos. */
export function newLayoutBlock(schema: Schema, kind: LayoutKind): ProseMirrorNode {
  const paragraph = schema.nodes.paragraph!;
  return kind === "imageText"
    ? schema.nodes.imageText!.create({ side: "left" }, paragraph.create())
    : schema.nodes.photos!.create({ photos: [emptyPhoto(), emptyPhoto()] });
}

/** A new, empty block of the "+" menu. */
export function newBlock(schema: Schema, kind: BlockKind): ProseMirrorNode {
  const { paragraph, heading, bulletList, orderedList, listItem, blockquote } = schema.nodes;
  const item = () => listItem!.create(null, paragraph!.create());
  switch (kind) {
    case "paragraph":
      return paragraph!.create();
    case "heading2":
      return heading!.create({ level: 2 });
    case "heading3":
      return heading!.create({ level: 3 });
    case "bulletList":
      return bulletList!.create(null, item());
    case "orderedList":
      return orderedList!.create(null, item());
    case "blockquote":
      return blockquote!.create(null, paragraph!.create());
    default:
      return newLayoutBlock(schema, kind);
  }
}

/** Where the post's top-level block number `index` starts. */
function topLevelStart(doc: ProseMirrorNode, index: number): number {
  let position = 0;
  for (let child = 0; child < index; child += 1) position += doc.child(child).nodeSize;
  return position;
}

/** The post's top-level block that holds the cursor (or the selected block): which, and where. */
export function currentTopBlock(
  state: EditorState,
): { index: number; pos: number; node: ProseMirrorNode } | null {
  const { doc, selection } = state;
  if (doc.childCount === 0) return null;
  const index = Math.min(selection.$from.index(0), doc.childCount - 1);
  return { index, pos: topLevelStart(doc, index), node: doc.child(index) };
}

/**
 * Puts a block between the post's top-level blocks: in place of the empty paragraph that holds the
 * cursor, else after the top-level block that holds it (never inside a list, a quote or a layout
 * block). The cursor then goes into the new block's text; after a block without text (photos, an
 * image), into the paragraph that follows it (added when there is none).
 */
export function insertBlock(state: EditorState, block: ProseMirrorNode): Transaction {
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

/**
 * Moves the top-level block holding the cursor (or the selected block) one place up (-1) or down
 * (1): it swaps with its neighbour, and the cursor or the selection moves with it. Null at the
 * start or the end of the post.
 */
/**
 * The last top-level block a move can reach. The editor keeps an empty paragraph at the end of a
 * post (Tiptap's TrailingNode), the place to write after the last block: that one is neither moved
 * nor moved past (moving past it would only add another one).
 */
function lastMovable(doc: ProseMirrorNode): number {
  const last = doc.lastChild;
  const trailing = doc.childCount > 1 && last?.type.name === "paragraph" && last.content.size === 0;
  return doc.childCount - (trailing ? 2 : 1);
}

/** Whether the block holding the cursor can move up (-1) or down (1). */
export function canMoveBlock(state: EditorState, direction: -1 | 1): boolean {
  const block = currentTopBlock(state);
  if (!block) return false;
  const last = lastMovable(state.doc);
  const other = block.index + direction;
  return block.index <= last && other >= 0 && other <= last;
}

export function moveBlock(state: EditorState, direction: -1 | 1): Transaction | null {
  const block = currentTopBlock(state);
  if (!block || !canMoveBlock(state, direction)) return null;
  const { doc, selection } = state;
  const other = block.index + direction;
  const upper = Math.min(block.index, other);
  const first = doc.child(upper);
  const second = doc.child(upper + 1);
  const from = topLevelStart(doc, upper);
  const tr = state.tr.replaceWith(
    from,
    from + first.nodeSize + second.nodeSize,
    Fragment.from([second, first]),
  );
  // The block moves past its neighbour: so do the positions inside it.
  const shift = (direction === -1 ? -1 : 1) * doc.child(other).nodeSize;
  const start = block.pos;
  const end = block.pos + block.node.nodeSize;
  if (selection.from >= start && selection.to <= end && selection instanceof NodeSelection) {
    tr.setSelection(NodeSelection.create(tr.doc, selection.from + shift));
  } else if (selection.from >= start && selection.to <= end && selection instanceof TextSelection) {
    tr.setSelection(TextSelection.create(tr.doc, selection.anchor + shift, selection.head + shift));
  } else {
    tr.setSelection(Selection.near(tr.doc.resolve(start + shift + 1)));
  }
  return tr.scrollIntoView();
}

/** A drag started from a block's handle: ProseMirror's own drag, with the block's selection. */
export interface BlockDrag {
  slice: Slice;
  move: boolean;
  /** ProseMirror deletes this node where it was when the drop moves it. */
  node: NodeSelection;
}

/**
 * Starts dragging the top-level block holding the cursor from its handle, outside the text: the
 * block is selected, put on the drag's data and handed to ProseMirror as its own drag, so that a
 * drop in the text moves it (deleted where it was, put where it lands). Returns the drag.
 */
export function startBlockDrag(view: EditorView, data: DataTransfer): BlockDrag | null {
  const block = currentTopBlock(view.state);
  if (!block) return null;
  const node = NodeSelection.create(view.state.doc, block.pos);
  view.dispatch(view.state.tr.setSelection(node));
  const slice = node.content();
  const { dom, text } = view.serializeForClipboard(slice);
  data.clearData();
  data.setData("text/html", dom.innerHTML);
  data.setData("text/plain", text);
  data.effectAllowed = "copyMove";
  const shown = view.nodeDOM(block.pos);
  if (shown instanceof HTMLElement) data.setDragImage(shown, 0, 0);
  const drag: BlockDrag = { slice, move: true, node };
  view.dragging = drag;
  return drag;
}

/**
 * Ends a drag started from a handle. A drop in the text ends ProseMirror's drag itself; a drag
 * dropped elsewhere or cancelled ends on the handle, outside the text, where ProseMirror does not
 * listen.
 */
export function endBlockDrag(view: EditorView, drag: BlockDrag | null): void {
  if (drag && view.dragging === drag) view.dragging = null;
}

/** Word's keys to move a block: Alt+Shift+↑ and Alt+Shift+↓. */
export const BlockMoves = Extension.create({
  name: "blockMoves",
  addKeyboardShortcuts() {
    const move = (direction: -1 | 1) => () => {
      const tr = moveBlock(this.editor.state, direction);
      if (tr) this.editor.view.dispatch(tr);
      return true;
    };
    return { "Alt-Shift-ArrowUp": move(-1), "Alt-Shift-ArrowDown": move(1) };
  },
});

/** Where an image goes for a position: there, or after the layout block holding it. */
export function imagePosition(state: EditorState, position: number): number {
  const $position = state.doc.resolve(position);
  for (let depth = $position.depth; depth > 0; depth -= 1) {
    if ($position.node(depth).type.isInGroup("layout")) return $position.after(depth);
  }
  return position;
}
