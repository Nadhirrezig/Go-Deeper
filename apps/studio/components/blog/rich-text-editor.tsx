"use client";

import type { BlogSite } from "@vipgroup/shared";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { useEffect, useRef } from "react";
import {
  blogContentExtensions,
  imagePosition,
  insertLayoutBlock,
  newLayoutBlock,
  type LayoutKind,
} from "../../lib/blog/blocks";
import { BLOG_IMAGE_TYPES, keepPastedImages } from "../../lib/blog/images";
import { ALT_QUESTION, BlockUploadContext, ImageTextBlock, PhotosBlock } from "./block-views";

/**
 * The editor's content: titles from h2 (the page's h1 is the post's title), editable links,
 * uploaded images between paragraphs, and the layout blocks with their views.
 */
const extensions = blogContentExtensions({ imageText: ImageTextBlock, photos: PhotosBlock });

const imageFiles = (files: FileList | null | undefined): File[] =>
  [...(files ?? [])].filter((file) => file.type.startsWith("image/"));

/** The layout blocks the toolbar adds (D2). */
const BLOCKS: { kind: LayoutKind; text: string }[] = [
  { kind: "imageText", text: "Image + texte" },
  { kind: "photos", text: "Deux photos" },
];

function addBlock(editor: Editor, kind: LayoutKind) {
  editor.view.dispatch(insertLayoutBlock(editor.state, newLayoutBlock(editor.schema, kind)));
  editor.view.focus();
}

interface Tool {
  label: string;
  text: string;
  active?: (editor: Editor) => boolean;
  run: (editor: Editor) => void;
}

function editLink(editor: Editor) {
  const current = editor.getAttributes("link").href as string | undefined;
  const href = window.prompt(
    "Adresse du lien (vide pour retirer le lien) :",
    current ?? "https://",
  );
  if (href === null) return;
  const chain = editor.chain().focus().extendMarkRange("link");
  if (href.trim() === "" || href.trim() === "https://") chain.unsetLink().run();
  else chain.setLink({ href: href.trim() }).run();
}

const TOOLS: Tool[] = [
  {
    label: "Gras",
    text: "G",
    active: (e) => e.isActive("bold"),
    run: (e) => e.chain().focus().toggleBold().run(),
  },
  {
    label: "Italique",
    text: "I",
    active: (e) => e.isActive("italic"),
    run: (e) => e.chain().focus().toggleItalic().run(),
  },
  {
    label: "Souligné",
    text: "S",
    active: (e) => e.isActive("underline"),
    run: (e) => e.chain().focus().toggleUnderline().run(),
  },
  {
    label: "Titre de section",
    text: "T2",
    active: (e) => e.isActive("heading", { level: 2 }),
    run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    label: "Sous-titre de section",
    text: "T3",
    active: (e) => e.isActive("heading", { level: 3 }),
    run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(),
  },
  {
    label: "Liste à puces",
    text: "•",
    active: (e) => e.isActive("bulletList"),
    run: (e) => e.chain().focus().toggleBulletList().run(),
  },
  {
    label: "Liste numérotée",
    text: "1.",
    active: (e) => e.isActive("orderedList"),
    run: (e) => e.chain().focus().toggleOrderedList().run(),
  },
  {
    label: "Citation",
    text: "«»",
    active: (e) => e.isActive("blockquote"),
    run: (e) => e.chain().focus().toggleBlockquote().run(),
  },
  { label: "Lien", text: "Lien", active: (e) => e.isActive("link"), run: editLink },
  { label: "Annuler", text: "↶", run: (e) => e.chain().focus().undo().run() },
  { label: "Rétablir", text: "↷", run: (e) => e.chain().focus().redo().run() },
];

/**
 * Word-like editor for a post's content (Tiptap). `value` is read once; changes go to onChange.
 * With `onImage` (uploads a file, gives its address or null), images can be inserted from the
 * toolbar, dropped or pasted as files, and the layout blocks added ("Image + texte", "Deux
 * photos"). `site` is the post's site: its images survive a cut and paste.
 */
export function RichTextEditor({
  value,
  onChange,
  label,
  readOnly = false,
  onImage,
  site,
}: {
  value: string;
  onChange: (html: string) => void;
  label: string;
  readOnly?: boolean;
  onImage?: (file: File) => Promise<string | null>;
  site?: BlogSite;
}) {
  // The editor's handlers are set once: they reach the latest props and editor through refs.
  const onImageRef = useRef(onImage);
  const siteRef = useRef(site);
  const editorRef = useRef<Editor | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    onImageRef.current = onImage;
    siteRef.current = site;
  });

  /**
   * Uploads each file in turn and inserts it at `at` (or at the cursor), as it arrives; never
   * inside a layout block (after it).
   */
  async function insertImages(files: File[], at?: number, askAlt = false) {
    for (const file of files) {
      const src = await onImageRef.current?.(file);
      const current = editorRef.current;
      if (!src || !current) continue;
      const alt = askAlt ? (window.prompt(ALT_QUESTION) ?? "").trim() : "";
      const image = { type: "image", attrs: { src, alt } };
      const position = at ?? current.state.selection.from;
      const where = imagePosition(current.state, position);
      const chain = at === undefined ? current.chain().focus() : current.chain();
      if (at === undefined && where === position) chain.insertContent(image).run();
      else chain.insertContentAt(where, image).run();
    }
  }

  const editor = useEditor({
    extensions,
    content: value,
    editable: !readOnly,
    // Rendered on the server first: let the browser create the editor.
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: "blog-editor-content min-h-72 px-4 py-3 outline-none",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
      },
      // An image file dropped or pasted is uploaded like one picked from the toolbar.
      handleDrop: (view, event, _slice, moved) => {
        const files = imageFiles(event.dataTransfer?.files);
        if (moved || !files.length || !onImageRef.current) return false;
        event.preventDefault();
        void insertImages(
          files,
          view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos,
        );
        return true;
      },
      handlePaste: (_view, event) => {
        const files = imageFiles(event.clipboardData?.files);
        if (!files.length || !onImageRef.current) return false;
        event.preventDefault();
        void insertImages(files);
        return true;
      },
      // Images copied from other websites cannot be kept (a post holds its site's images only).
      transformPastedHTML: (html) => keepPastedImages(html, siteRef.current),
    },
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
  });
  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);
  // Re-render the toolbar when the selection or the content changes (active buttons).
  const active = useEditorState({
    editor,
    selector: ({ editor }) => (editor ? TOOLS.map((tool) => tool.active?.(editor) ?? false) : []),
  });

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-white/70 focus-within:border-zinc-400">
      {!readOnly && (
        <div
          role="toolbar"
          aria-label="Mise en forme"
          className="flex flex-wrap gap-1 border-b border-border p-1.5"
        >
          {TOOLS.map((tool, index) => (
            <button
              key={tool.label}
              type="button"
              aria-label={tool.label}
              title={tool.label}
              aria-pressed={tool.active ? Boolean(active?.[index]) : undefined}
              disabled={!editor}
              // A click keeps the focus and the selection in the text (keyboard users still
              // reach the buttons with Tab).
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor && tool.run(editor)}
              className={
                "h-8 min-w-8 rounded-lg px-2 text-sm font-medium transition " +
                (active?.[index] ? "bg-zinc-900 text-white" : "hover:bg-zinc-900/5")
              }
            >
              {tool.text}
            </button>
          ))}
          {onImage && (
            <>
              <button
                type="button"
                aria-label="Insérer une image"
                title="Insérer une image"
                disabled={!editor}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => fileInput.current?.click()}
                className="h-8 min-w-8 rounded-lg px-2 text-sm font-medium transition hover:bg-zinc-900/5"
              >
                Image
              </button>
              <input
                ref={fileInput}
                type="file"
                accept={BLOG_IMAGE_TYPES.join(",")}
                hidden
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                  const files = imageFiles(event.target.files);
                  event.target.value = ""; // the same file can be picked again
                  void insertImages(files, undefined, true);
                }}
              />
              {BLOCKS.map((block) => (
                <button
                  key={block.kind}
                  type="button"
                  aria-label={`Insérer un bloc ${block.text}`}
                  title={`Insérer un bloc « ${block.text} »`}
                  disabled={!editor}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => editor && addBlock(editor, block.kind)}
                  className="h-8 min-w-8 rounded-lg px-2 text-sm font-medium transition hover:bg-zinc-900/5"
                >
                  {block.text}
                </button>
              ))}
            </>
          )}
        </div>
      )}
      {/* The blocks upload their photos like the toolbar's images. */}
      <BlockUploadContext.Provider value={readOnly ? null : (onImage ?? null)}>
        <EditorContent editor={editor} />
      </BlockUploadContext.Provider>
    </div>
  );
}
