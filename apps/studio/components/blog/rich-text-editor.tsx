"use client";

import type { BlogSite } from "@vipgroup/shared";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import {
  blogContentExtensions,
  canMoveBlock,
  currentTopBlock,
  endBlockDrag,
  imagePosition,
  insertBlock,
  moveBlock,
  newBlock,
  startBlockDrag,
  type BlockDrag,
} from "../../lib/blog/blocks";
import { BLOG_IMAGE_TYPES, keepPastedImages } from "../../lib/blog/images";
import { BlockMenu, type BlockChoice } from "./block-menu";
import { ALT_QUESTION, BlockUploadContext, ImageTextBlock, PhotosBlock } from "./block-views";

/**
 * The editor's content: titles from h2 (the page's h1 is the post's title), editable links,
 * uploaded images between paragraphs, the layout blocks with their views, and the keys that move
 * blocks.
 */
const extensions = blogContentExtensions({ imageText: ImageTextBlock, photos: PhotosBlock });

const imageFiles = (files: FileList | null | undefined): File[] =>
  [...(files ?? [])].filter((file) => file.type.startsWith("image/"));

/** A click keeps the focus and the selection in the text (keyboard users still reach it with Tab). */
const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault();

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

/** A post's HTML without the empty paragraphs at its end. */
const withoutEndLines = (html: string) => html.replace(/(?:<p><\/p>)+$/, "");

/** The top-level block holding the cursor: where its handle stands (px from the editor's top), where it can move. */
interface Handle {
  top: number;
  up: boolean;
  down: boolean;
}

function locateHandle(editor: Editor, box: HTMLElement): Handle | null {
  const block = editor.isDestroyed ? null : currentTopBlock(editor.state);
  if (!block) return null;
  let dom: Node | null = null;
  try {
    dom = editor.view.nodeDOM(block.pos);
  } catch {
    return null; // not on the page yet
  }
  if (!(dom instanceof HTMLElement)) return null;
  return {
    top: Math.round(dom.getBoundingClientRect().top - box.getBoundingClientRect().top),
    up: canMoveBlock(editor.state, -1),
    down: canMoveBlock(editor.state, 1),
  };
}

const sameHandle = (a: Handle | null, b: Handle | null) =>
  a === b || (a !== null && b !== null && a.top === b.top && a.up === b.up && a.down === b.down);

function GutterButton({
  ref,
  label,
  hint,
  disabled,
  onClick,
  children,
  ...rest
}: {
  ref?: Ref<HTMLButtonElement>;
  label: string;
  hint?: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  "aria-haspopup"?: "menu";
  "aria-expanded"?: boolean;
  "aria-controls"?: string;
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={hint ?? label}
      disabled={disabled}
      onMouseDown={keepFocus}
      onClick={onClick}
      className="grid size-6 place-items-center rounded-md text-sm leading-none text-zinc-500 transition hover:bg-zinc-900/5 hover:text-zinc-900 disabled:opacity-30"
      {...rest}
    >
      {children}
    </button>
  );
}

/**
 * Word-like editor for a post's content (Tiptap). `value` is read once; changes go to onChange.
 * The block holding the cursor has a handle beside it: "+" adds a block after it (the same menu
 * as the toolbar's "Ajouter"), ↑ ↓ move it (also Alt+Maj+↑ / ↓), and it can be dragged elsewhere.
 * With `onImage` (uploads a file, gives its address or null), images and the layout blocks can be
 * added, and image files dropped or pasted. `site` is the post's site: its images survive a cut
 * and paste. With `toolbarSlot`, the toolbar goes there (null: not yet shown).
 */
export function RichTextEditor({
  value,
  onChange,
  label,
  readOnly = false,
  onImage,
  site,
  toolbarSlot,
  lang,
}: {
  value: string;
  onChange: (html: string) => void;
  label: string;
  /** The text's language (spelling, screen readers). */
  lang?: string;
  readOnly?: boolean;
  onImage?: (file: File) => Promise<string | null>;
  site?: BlogSite;
  toolbarSlot?: HTMLElement | null;
}) {
  // The editor's handlers are set once: they reach the latest props and editor through refs.
  const onImageRef = useRef(onImage);
  const siteRef = useRef(site);
  const editorRef = useRef<Editor | null>(null);
  /** The content as loaded, then as last sent to `onChange`. */
  const reported = useRef<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const toolbarAdd = useRef<HTMLButtonElement>(null);
  const handleAdd = useRef<HTMLButtonElement>(null);
  const dragging = useRef<BlockDrag | null>(null);
  const [menu, setMenu] = useState<"toolbar" | "handle" | null>(null);
  const [handle, setHandle] = useState<Handle | null>(null);
  const menuId = useId();
  useEffect(() => {
    onImageRef.current = onImage;
    siteRef.current = site;
  });

  /**
   * Uploads each file in turn and adds it as it arrives: at a position (a drop), at the cursor (a
   * paste), or as a block after the cursor's ("+" menu). Never inside a layout block (after it).
   */
  async function insertImages(files: File[], where: number | "cursor" | "block", askAlt = false) {
    for (const file of files) {
      const src = await onImageRef.current?.(file);
      const current = editorRef.current;
      if (!src || !current || current.isDestroyed) continue;
      const alt = askAlt ? (window.prompt(ALT_QUESTION) ?? "").trim() : "";
      if (where === "block") {
        const image = current.schema.nodes.image!.create({ src, alt });
        current.view.dispatch(insertBlock(current.state, image));
        current.view.focus();
        continue;
      }
      const image = { type: "image", attrs: { src, alt } };
      const position = where === "cursor" ? current.state.selection.from : where;
      const at = imagePosition(current.state, position);
      const chain = where === "cursor" ? current.chain().focus() : current.chain();
      if (where === "cursor" && at === position) chain.insertContent(image).run();
      else chain.insertContentAt(at, image).run();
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
        class: "blog-editor-content min-h-48 outline-none",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
        ...(lang ? { lang } : {}),
      },
      // An image file dropped or pasted is uploaded like one picked in the "+" menu.
      handleDrop: (view, event, _slice, moved) => {
        const files = imageFiles(event.dataTransfer?.files);
        if (moved || !files.length || !onImageRef.current) return false;
        event.preventDefault();
        const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        void insertImages(files, position ?? "cursor");
        return true;
      },
      handlePaste: (_view, event) => {
        const files = imageFiles(event.clipboardData?.files);
        if (!files.length || !onImageRef.current) return false;
        event.preventDefault();
        void insertImages(files, "cursor");
        return true;
      },
      // Images copied from other websites cannot be kept (a post holds its site's images only).
      transformPastedHTML: (html) => keepPastedImages(html, siteRef.current),
    },
    onCreate: ({ editor }) => {
      reported.current = editor.getHTML();
    },
    onUpdate: ({ editor }) => {
      const html = editor.getHTML();
      // The empty line the editor adds after a final block (Tiptap's TrailingNode) on the first
      // click is no change: saving drops it (cleanBlogHtml).
      if (
        reported.current !== null &&
        withoutEndLines(html) === withoutEndLines(reported.current)
      ) {
        return;
      }
      reported.current = html;
      onChange(html);
    },
  });
  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);
  // Re-render the toolbar when the selection or the content changes (active buttons).
  const active = useEditorState({
    editor,
    selector: ({ editor }) => (editor ? TOOLS.map((tool) => tool.active?.(editor) ?? false) : []),
  });

  // The handle follows the block holding the cursor, and its moves (typing, images loading…).
  useEffect(() => {
    if (!editor || readOnly) return;
    const place = () => {
      const container = box.current;
      if (!container) return;
      const next = locateHandle(editor, container);
      setHandle((previous) => (sameHandle(previous, next) ? previous : next));
    };
    place();
    editor.on("create", place);
    editor.on("transaction", place);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (box.current) observer?.observe(box.current);
    window.addEventListener("resize", place);
    return () => {
      editor.off("create", place);
      editor.off("transaction", place);
      observer?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [editor, readOnly]);

  function move(direction: -1 | 1) {
    if (!editor) return;
    const tr = moveBlock(editor.state, direction);
    if (tr) editor.view.dispatch(tr);
  }

  function pick(kind: BlockChoice) {
    setMenu(null);
    if (!editor) return;
    if (kind === "image") return void fileInput.current?.click();
    editor.view.dispatch(insertBlock(editor.state, newBlock(editor.schema, kind)));
    editor.view.focus();
  }

  function closeMenu(back: boolean) {
    const opener = menu === "toolbar" ? toolbarAdd.current : handleAdd.current;
    setMenu(null);
    if (back) opener?.focus();
  }

  /** Starts dragging the block holding the cursor: ProseMirror moves it where it is dropped. */
  function startDrag(event: DragEvent<HTMLElement>) {
    if (editor) dragging.current = startBlockDrag(editor.view, event.dataTransfer);
  }

  function endDrag() {
    if (editor && !editor.isDestroyed) endBlockDrag(editor.view, dragging.current);
    dragging.current = null;
  }

  const photos = Boolean(onImage);
  const toolbar = readOnly ? null : (
    <div role="toolbar" aria-label="Mise en forme" className="flex flex-wrap items-center gap-1">
      {TOOLS.map((tool, index) => (
        <button
          key={tool.label}
          type="button"
          aria-label={tool.label}
          title={tool.label}
          aria-pressed={tool.active ? Boolean(active?.[index]) : undefined}
          disabled={!editor}
          onMouseDown={keepFocus}
          onClick={() => editor && tool.run(editor)}
          className={
            "h-8 min-w-8 rounded-lg px-2 text-sm font-medium transition " +
            (active?.[index] ? "bg-zinc-900 text-white" : "hover:bg-zinc-900/5")
          }
        >
          {tool.text}
        </button>
      ))}
      <div className="relative">
        <button
          ref={toolbarAdd}
          type="button"
          aria-label="Ajouter un bloc"
          title="Ajouter un bloc après celui du curseur"
          aria-haspopup="menu"
          aria-expanded={menu === "toolbar"}
          aria-controls={menu === "toolbar" ? menuId : undefined}
          disabled={!editor}
          onMouseDown={keepFocus}
          onClick={() => setMenu((open) => (open === "toolbar" ? null : "toolbar"))}
          className="h-8 rounded-lg bg-zinc-900/5 px-2.5 text-sm font-medium transition hover:bg-zinc-900/10"
        >
          + Ajouter
        </button>
        {menu === "toolbar" && (
          <BlockMenu
            id={menuId}
            className="top-full left-0 mt-2"
            photos={photos}
            onPick={pick}
            onClose={closeMenu}
          />
        )}
      </div>
    </div>
  );

  return (
    <div ref={box} className="rich-text-editor relative">
      {toolbarSlot === undefined
        ? toolbar && <div className="mb-3 rounded-xl border border-border p-1.5">{toolbar}</div>
        : toolbarSlot && toolbar
          ? createPortal(toolbar, toolbarSlot)
          : null}
      {/* The blocks upload their photos like the "+" menu's images. */}
      <BlockUploadContext.Provider value={readOnly ? null : (onImage ?? null)}>
        <EditorContent editor={editor} />
      </BlockUploadContext.Provider>
      {!readOnly && editor && handle && (
        <div className="block-gutter" style={{ top: handle.top }}>
          <div className="relative grid grid-cols-2 gap-0.5">
            <GutterButton
              ref={handleAdd}
              label="Ajouter un bloc ici"
              hint="Ajouter un bloc après celui-ci"
              aria-haspopup="menu"
              aria-expanded={menu === "handle"}
              aria-controls={menu === "handle" ? menuId : undefined}
              onClick={() => setMenu((open) => (open === "handle" ? null : "handle"))}
            >
              +
            </GutterButton>
            {/* A block that cannot move (the only one, or the empty line at the end) shows "+" alone. */}
            {(handle.up || handle.down) && (
              <>
                <span
                  draggable
                  tabIndex={-1}
                  aria-hidden="true"
                  title="Glisser pour déplacer le bloc"
                  onDragStart={startDrag}
                  onDragEnd={endDrag}
                  className="grid size-6 cursor-grab place-items-center rounded-md text-zinc-400 transition select-none hover:bg-zinc-900/5 hover:text-zinc-900 active:cursor-grabbing"
                >
                  ⠿
                </span>
                <GutterButton
                  label="Monter le bloc"
                  hint="Monter le bloc (Alt+Maj+↑)"
                  disabled={!handle.up}
                  onClick={() => move(-1)}
                >
                  ↑
                </GutterButton>
                <GutterButton
                  label="Descendre le bloc"
                  hint="Descendre le bloc (Alt+Maj+↓)"
                  disabled={!handle.down}
                  onClick={() => move(1)}
                >
                  ↓
                </GutterButton>
              </>
            )}
            {menu === "handle" && (
              <BlockMenu
                id={menuId}
                className="top-0 left-full ml-2"
                photos={photos}
                onPick={pick}
                onClose={closeMenu}
              />
            )}
          </div>
        </div>
      )}
      {!readOnly && (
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
            void insertImages(files, "block", true);
          }}
        />
      )}
    </div>
  );
}
