// @vitest-environment jsdom
import { Editor, getHTMLFromFragment } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TextSelection, type EditorState } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { blockAttributes, emptyPhotoSlots } from "../lib/blog/block-markup";
import {
  blogContentExtensions,
  imagePosition,
  insertLayoutBlock,
  newLayoutBlock,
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
  state.apply(insertLayoutBlock(state, newLayoutBlock(state.schema, kind)));

const EMPTY_PHOTOS = `<div data-block="photos"><figure></figure><figure></figure></div>`;
const EMPTY_IMAGE_TEXT = `<div data-block="image-text" data-side="left"><div><p></p></div><figure></figure></div>`;

describe("insertLayoutBlock", () => {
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
