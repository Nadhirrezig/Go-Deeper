// @vitest-environment jsdom
import { Editor, getHTMLFromFragment } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection, TextSelection, type EditorState } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { blockAttributes, emptyPhotoSlots } from "../lib/blog/block-markup";
import {
  blogContentExtensions,
  canMoveBlock,
  currentTopBlock,
  imagePosition,
  insertBlock,
  moveBlock,
  newBlock,
  newLayoutBlock,
  type BlockKind,
  type LayoutKind,
} from "../lib/blog/blocks";

const A = "/blog-media/vipvisa/6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11.webp";
const B = "/blog-media/vipvisa/00000000-0000-4000-8000-000000000001.webp";

const IMAGE_TEXT =
  `<div data-block="image-text" data-side="right"><div><h2>Le visa</h2>` +
  `<p>Un <strong>texte</strong>.</p><ul><li><p>un</p></li></ul></div>` +
  `<figure><img src="${A}" alt="Une plage"></figure></div>`;
const PHOTOS =
  `<div data-block="photos"><figure><img src="${A}" alt="Rue"><figcaption>Tunis, la médina</figcaption></figure>` +
  `<figure><img src="${B}" alt=""></figure></div>`;

const editors: Editor[] = [];
function editorWith(html: string): Editor {
  const editor = new Editor({ extensions: blogContentExtensions(), content: html });
  editors.push(editor);
  return editor;
}
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

/** The editor's HTML for some HTML it loads. */
const roundTrip = (html: string) => editorWith(html).getHTML();

const html = (state: EditorState) => getHTMLFromFragment(state.doc.content, state.schema);

/** The top-level blocks' names. */
const tops = (doc: ProseMirrorNode) => doc.content.content.map((node) => node.type.name);

describe("layout blocks: HTML in and out", () => {
  it("reads and writes both blocks as they are", () => {
    const post = `<p>Intro</p>${IMAGE_TEXT}${PHOTOS}<p>Fin</p>`;
    expect(roundTrip(post)).toBe(post);
  });

  it("keeps photos not added yet as empty places", () => {
    const post =
      `<div data-block="image-text" data-side="left"><div><p>Texte</p></div><figure></figure></div>` +
      `<div data-block="photos"><figure></figure><figure></figure></div><p>Fin</p>`;
    expect(roundTrip(post)).toBe(post);
  });

  it("reads what is missing or wrong in a block as its defaults", () => {
    expect(
      roundTrip(
        `<div data-block="image-text" data-side="gauche"><div><p>x</p></div></div>` +
          `<div data-block="photos"><figure><img src="${A}"><figcaption> C </figcaption></figure></div><p>y</p>`,
      ),
    ).toBe(
      `<div data-block="image-text" data-side="left"><div><p>x</p></div><figure></figure></div>` +
        `<div data-block="photos"><figure><img src="${A}" alt=""><figcaption>C</figcaption></figure>` +
        `<figure></figure></div><p>y</p>`,
    );
    // No text: an empty paragraph to write in.
    expect(roundTrip(`<div data-block="image-text"></div><p>y</p>`)).toBe(
      `<div data-block="image-text" data-side="left"><div><p></p></div><figure></figure></div><p>y</p>`,
    );
  });

  it("keeps a lost block's text and photo as plain content", () => {
    expect(
      roundTrip(`<div><div><p>Texte</p></div><figure><img src="${A}" alt="x"></figure></div>`),
    ).toBe(`<p>Texte</p><img src="${A}" alt="x">`);
  });

  it("never puts a block inside a list, a quote or another block", () => {
    const editor = editorWith(
      `<ul><li><p>a</p>${PHOTOS}</li></ul><blockquote>${PHOTOS}</blockquote>` +
        `<div data-block="image-text"><div><p>b</p>${PHOTOS}</div></div>`,
    );
    const nested: string[] = [];
    editor.state.doc.descendants((node, _pos, parent) => {
      if (node.type.isInGroup("layout") && parent !== editor.state.doc) nested.push(node.type.name);
    });
    expect(nested).toEqual([]);
    expect(tops(editor.state.doc).filter((name) => name === "photos")).toHaveLength(3);
  });
});

/** The editor's state for `post`, with the cursor at the start of the text `at` ("" for the first empty paragraph). */
function cursorAt(post: string, at: string): EditorState {
  const { state } = editorWith(post);
  let position = -1;
  state.doc.descendants((node, pos) => {
    if (position >= 0) return false;
    if (at && node.isText && node.text!.includes(at)) position = pos + node.text!.indexOf(at);
    if (!at && node.type.name === "paragraph" && node.content.size === 0) position = pos + 1;
    return true;
  });
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, position)));
}

const insert = (state: EditorState, kind: LayoutKind) =>
  state.apply(insertBlock(state, newLayoutBlock(state.schema, kind)));

const EMPTY_PHOTOS = `<div data-block="photos"><figure></figure><figure></figure></div>`;
const EMPTY_IMAGE_TEXT = `<div data-block="image-text" data-side="left"><div><p></p></div><figure></figure></div>`;

describe("insertBlock (layout blocks)", () => {
  it("takes the place of the empty paragraph holding the cursor", () => {
    const after = insert(cursorAt("<p>Intro</p><p></p><p>Fin</p>", ""), "photos");
    expect(html(after)).toBe(`<p>Intro</p>${EMPTY_PHOTOS}<p>Fin</p>`);
    // A block without text: the cursor goes on to the paragraph after it.
    expect(after.selection.$from.parent.textContent).toBe("Fin");
  });

  it("goes after the paragraph, list or block holding the cursor, and the cursor into its text", () => {
    let after = insert(cursorAt("<p>Intro</p><p>Fin</p>", "tro"), "imageText");
    expect(html(after)).toBe(`<p>Intro</p>${EMPTY_IMAGE_TEXT}<p>Fin</p>`);
    expect(after.selection.$from.node(1).type.name).toBe("imageText");

    after = insert(cursorAt("<ul><li><p>un</p></li></ul><p>Fin</p>", "un"), "imageText");
    expect(tops(after.doc)).toEqual(["bulletList", "imageText", "paragraph"]);

    after = insert(cursorAt(`${IMAGE_TEXT}<p>Fin</p>`, "texte"), "photos");
    expect(tops(after.doc)).toEqual(["imageText", "photos", "paragraph"]);
  });

  it("adds a paragraph after a photos block that ends the post, to go on writing", () => {
    const after = insert(cursorAt("<p>Intro</p><h2>Fin</h2>", "Fin"), "photos");
    expect(html(after)).toBe(`<p>Intro</p><h2>Fin</h2>${EMPTY_PHOTOS}<p></p>`);
    expect(after.selection.$from.parent.type.name).toBe("paragraph");
    expect(after.selection.$from.depth).toBe(1);
  });
});

describe("insertBlock (the « + » menu's blocks)", () => {
  const add = (state: EditorState, kind: BlockKind) =>
    state.apply(insertBlock(state, newBlock(state.schema, kind)));

  it("makes each text block empty, with the cursor in it", () => {
    const cases: [BlockKind, string][] = [
      ["paragraph", "<p></p>"],
      ["heading2", "<h2></h2>"],
      ["heading3", "<h3></h3>"],
      ["bulletList", "<ul><li><p></p></li></ul>"],
      ["orderedList", "<ol><li><p></p></li></ol>"],
      ["blockquote", "<blockquote><p></p></blockquote>"],
    ];
    for (const [kind, made] of cases) {
      const after = add(cursorAt("<p>Intro</p><p>Fin</p>", "tro"), kind);
      expect(html(after)).toBe(`<p>Intro</p>${made}<p>Fin</p>`);
      expect(after.selection.$from.parent.isTextblock).toBe(true);
      expect(after.selection.$from.index(0)).toBe(1);
    }
  });

  it("puts an image after the block, and the cursor on the paragraph after it", () => {
    const state = cursorAt(`<p>Intro</p>${IMAGE_TEXT}`, "texte");
    const image = state.schema.nodes.image!.create({ src: A, alt: "Carte" });
    const after = state.apply(insertBlock(state, image));
    expect(html(after)).toBe(`<p>Intro</p>${IMAGE_TEXT}<img src="${A}" alt="Carte"><p></p>`);
    expect(after.selection.$from.parent.type.name).toBe("paragraph");
  });
});

describe("moveBlock", () => {
  const POST = "<p>Un</p><h2>Deux</h2><ul><li><p>Trois</p></li></ul>";
  const move = (state: EditorState, direction: -1 | 1) => {
    const tr = moveBlock(state, direction);
    return tr ? state.apply(tr) : null;
  };

  // The editor adds an empty paragraph after a post that ends with a list (TrailingNode).
  const END = "<p></p>";

  it("swaps the cursor's top-level block with its neighbour, the cursor with it", () => {
    const state = cursorAt(POST, "eux");
    expect(html(state)).toBe(POST + END);
    const down = move(state, 1)!;
    expect(html(down)).toBe("<p>Un</p><ul><li><p>Trois</p></li></ul><h2>Deux</h2>" + END);
    expect(down.selection.$from.parent.textContent).toBe("Deux");
    expect(down.selection.$from.parentOffset).toBe(1);
    const up = move(move(down, -1)!, -1)!;
    expect(html(up)).toBe("<h2>Deux</h2><p>Un</p><ul><li><p>Trois</p></li></ul>" + END);
    expect(currentTopBlock(up)?.index).toBe(0);
    // A list moves whole, from any of its items.
    expect(html(move(cursorAt(POST, "rois"), -1)!)).toBe(
      "<p>Un</p><ul><li><p>Trois</p></li></ul><h2>Deux</h2>" + END,
    );
  });

  it("does nothing past the start or the end, and leaves the empty line at the end alone", () => {
    const first = cursorAt(POST, "Un");
    expect(move(first, -1)).toBeNull();
    expect([canMoveBlock(first, -1), canMoveBlock(first, 1)]).toEqual([false, true]);
    // The list is the last block: the empty paragraph after it is where the post goes on.
    const last = cursorAt(POST, "rois");
    expect(move(last, 1)).toBeNull();
    expect([canMoveBlock(last, -1), canMoveBlock(last, 1)]).toEqual([true, false]);
    const end = last.apply(last.tr.setSelection(TextSelection.atEnd(last.doc)));
    expect(currentTopBlock(end)?.index).toBe(3);
    expect([canMoveBlock(end, -1), canMoveBlock(end, 1)]).toEqual([false, false]);
    // A lone paragraph has nowhere to go.
    const alone = cursorAt("<p>Seul</p>", "eul");
    expect([canMoveBlock(alone, -1), canMoveBlock(alone, 1)]).toEqual([false, false]);
  });

  it("keeps a selected block selected, a layout block whole", () => {
    const state = editorWith(`<p>Avant</p>${PHOTOS}<p>Après</p>`).state;
    const selected = state.apply(
      state.tr.setSelection(NodeSelection.create(state.doc, state.doc.child(0).nodeSize)),
    );
    const up = move(selected, -1)!;
    expect(html(up)).toBe(`${PHOTOS}<p>Avant</p><p>Après</p>`);
    expect(up.selection instanceof NodeSelection && up.selection.node.type.name).toBe("photos");
    // In a layout block's text, the whole block moves.
    const inBlock = cursorAt(`<p>Avant</p>${IMAGE_TEXT}`, "texte");
    expect(tops(move(inBlock, -1)!.doc)).toEqual(["imageText", "paragraph", "paragraph"]);
  });
});

describe("imagePosition", () => {
  it("puts an image after the layout block holding the position, else there", () => {
    const inBlock = cursorAt(`<p>Intro</p>${IMAGE_TEXT}<p>Fin</p>`, "texte");
    const block = inBlock.doc.child(1);
    const blockEnd = inBlock.doc.child(0).nodeSize + block.nodeSize;
    expect(imagePosition(inBlock, inBlock.selection.from)).toBe(blockEnd);

    const inParagraph = cursorAt(`<p>Intro</p>${IMAGE_TEXT}<p>Fin</p>`, "Fin");
    expect(imagePosition(inParagraph, inParagraph.selection.from)).toBe(inParagraph.selection.from);
  });
});

describe("block-markup", () => {
  it("keeps a known block's settings only", () => {
    expect(
      blockAttributes({ "data-block": "image-text", "data-side": "right", class: "x" }),
    ).toEqual({
      "data-block": "image-text",
      "data-side": "right",
    });
    expect(blockAttributes({ "data-block": "image-text", "data-side": "top" })).toEqual({
      "data-block": "image-text",
      "data-side": "left",
    });
    expect(blockAttributes({ "data-block": "photos", "data-side": "right" })).toEqual({
      "data-block": "photos",
    });
    expect(blockAttributes({ "data-block": "carousel", style: "color:red" })).toEqual({});
  });

  it("counts the photos still to add", () => {
    expect(emptyPhotoSlots(`${IMAGE_TEXT}${PHOTOS}`)).toBe(0);
    expect(emptyPhotoSlots(`${EMPTY_IMAGE_TEXT}${EMPTY_PHOTOS}<p>x</p>`)).toBe(3);
    expect(emptyPhotoSlots(`<figure>\n<img src="${A}" />\n</figure><figure> </figure>`)).toBe(1);
  });
});
