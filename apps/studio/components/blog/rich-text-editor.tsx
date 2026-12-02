"use client";

import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";

/** The editor's content: headings start at h2 (the page's h1 is the title); links stay editable. */
const extensions = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
  }),
];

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

/** Word-like editor for a post's content (Tiptap). `value` is read once; changes go to onChange. */
export function RichTextEditor({
  value,
  onChange,
  label,
  readOnly = false,
}: {
  value: string;
  onChange: (html: string) => void;
  label: string;
  readOnly?: boolean;
}) {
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
    },
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
  });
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
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
