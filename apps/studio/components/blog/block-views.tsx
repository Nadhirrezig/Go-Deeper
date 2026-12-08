"use client";

import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { IMAGE_TEXT, PHOTOS, PHOTO_SIDES, isPhotoSide } from "../../lib/blog/block-markup";
import { ImageTextNode, PhotosNode, photosOf, type BlockPhoto } from "../../lib/blog/blocks";
import { BLOG_IMAGE_TYPES } from "../../lib/blog/images";

/**
 * How the layout blocks (D2) look and are edited in the editor: a bar with the block's name and
 * its settings, its text (an "Image + texte"), and its photos, added with a click or a drop.
 * Inside the block, the same HTML as the preview (block-markup.ts), so globals.css lays both out.
 */

/** Asked for each photo added, in a block or between paragraphs. */
export const ALT_QUESTION =
  "Décrivez l’image en une phrase (lue par Google et par les personnes malvoyantes). " +
  "Laissez vide si elle est seulement décorative.";

/** Uploads a photo to the post's site: its studio address, or null (the editor says why). */
export type UploadPhoto = (file: File) => Promise<string | null>;

/** How the blocks upload their photos: the editor's own uploads (none, no photo can be added). */
export const BlockUploadContext = createContext<UploadPhoto | null>(null);

/** Marks a block's controls: their events are the block's own, never the text editor's. */
const UI = { "data-block-ui": "" } as const;

const stopEvent = ({ event }: { event: Event }) =>
  event.target instanceof Element && event.target.closest("[data-block-ui]") !== null;

const firstImage = (files: FileList | null | undefined): File | undefined =>
  [...(files ?? [])].find((file) => file.type.startsWith("image/"));

function frameClass(selected: boolean) {
  return (
    "blog-block my-6 rounded-2xl p-3 ring-1 transition " +
    (selected ? "ring-2 ring-focus" : "ring-zinc-900/10 hover:ring-zinc-900/20")
  );
}

function BarButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label?: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={
        "h-7 rounded-lg px-2 font-medium transition " +
        (pressed ? "bg-zinc-900 text-white" : "hover:bg-zinc-900/5")
      }
    >
      {children}
    </button>
  );
}

/** The block's name, its settings and "Supprimer", above it (not part of the post). */
function BlockBar({
  name,
  onDelete,
  children,
}: {
  name: string;
  onDelete: () => void;
  children?: ReactNode;
}) {
  return (
    <div
      {...UI}
      contentEditable={false}
      className="mb-3 flex flex-wrap items-center gap-1 text-xs select-none"
    >
      <span className="mr-auto px-1 font-semibold tracking-wide text-muted-foreground uppercase">
        {name}
      </span>
      {children}
      <BarButton label={`Supprimer le bloc ${name}`} onClick={onDelete}>
        Supprimer
      </BarButton>
    </div>
  );
}

/**
 * A photo of a block: a place to click or drop a file into while there is none, else the photo
 * with "Changer la photo" and "Description". `which` tells the photos of a block apart ("1 sur 2").
 */
function PhotoSlot({
  photo,
  which,
  emptyShape,
  editable,
  upload,
  onChange,
}: {
  photo: BlockPhoto;
  which?: string;
  /** Tailwind classes giving the empty place its shape. */
  emptyShape: string;
  editable: boolean;
  upload: UploadPhoto | null;
  onChange: (change: { src?: string; alt?: string }) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  const [over, setOver] = useState(false);
  const named = (words: string) => (which ? `${words} (${which})` : words);

  async function send(file: File | undefined) {
    if (!file || !upload) return;
    setSending(true);
    try {
      const src = await upload(file);
      if (!src) return;
      const alt = window.prompt(ALT_QUESTION, photo.alt);
      onChange({ src, alt: (alt ?? photo.alt).trim() });
    } finally {
      setSending(false);
    }
  }

  function describe() {
    const alt = window.prompt(ALT_QUESTION, photo.alt);
    if (alt !== null) onChange({ alt: alt.trim() });
  }

  const picker = (
    <input
      ref={input}
      type="file"
      accept={BLOG_IMAGE_TYPES.join(",")}
      hidden
      tabIndex={-1}
      aria-hidden="true"
      onChange={(event) => {
        const file = firstImage(event.target.files);
        event.target.value = ""; // the same file can be picked again
        void send(file);
      }}
    />
  );

  if (!photo.src) {
    const shape = `flex w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed p-4 text-sm ${emptyShape}`;
    if (!editable || !upload) {
      return (
        <div className={`${shape} border-zinc-900/15 text-muted-foreground`}>Photo à ajouter</div>
      );
    }
    return (
      <>
        <button
          type="button"
          aria-label={named("Ajouter une photo")}
          disabled={sending}
          onClick={() => input.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setOver(false);
            void send(firstImage(event.dataTransfer.files));
          }}
          className={
            `${shape} transition ` +
            (over
              ? "border-focus bg-focus/10"
              : "border-zinc-900/15 bg-zinc-900/[0.03] hover:border-zinc-900/30 hover:bg-zinc-900/5")
          }
        >
          <span className="font-medium">
            {sending ? "Envoi de la photo…" : "Ajouter une photo"}
          </span>
          {!sending && <span className="text-xs text-muted-foreground">ou déposez-la ici</span>}
        </button>
        {picker}
      </>
    );
  }

  return (
    <div className="relative">
      {/* eslint-disable-next-line @next/next/no-img-element -- the editor shows the post's own photo */}
      <img src={photo.src} alt={photo.alt} />
      {editable && upload && (
        <div className="absolute inset-x-2 bottom-2 flex flex-wrap gap-1 text-xs">
          <button
            type="button"
            aria-label={named("Changer la photo")}
            disabled={sending}
            onClick={() => input.current?.click()}
            className="glass h-7 rounded-lg px-2 font-medium"
          >
            {sending ? "Envoi…" : "Changer la photo"}
          </button>
          <button
            type="button"
            aria-label={named("Description de la photo")}
            disabled={sending}
            onClick={describe}
            className="glass h-7 rounded-lg px-2 font-medium"
          >
            {photo.alt ? "Description ✓" : "Description"}
          </button>
          {picker}
        </div>
      )}
    </div>
  );
}

/**
 * A caption typed under a photo. The field keeps what is typed; a change from elsewhere (undo,
 * translation) is written into it.
 */
function CaptionInput({
  value,
  label,
  onChange,
}: {
  value: string;
  label: string;
  onChange: (caption: string) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (field.current && field.current.value !== value) field.current.value = value;
  }, [value]);
  return (
    <input
      ref={field}
      type="text"
      defaultValue={value}
      aria-label={label}
      placeholder="Légende (facultative)"
      onChange={(event) => onChange(event.target.value)}
      className="mt-2 w-full rounded-lg bg-transparent px-1 py-1 text-sm text-muted-foreground outline-none placeholder:text-zinc-400 focus:bg-white/80"
    />
  );
}

function ImageTextView({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
}: ReactNodeViewProps) {
  const side = isPhotoSide(node.attrs.side) ? node.attrs.side : "left";
  const photo: BlockPhoto = {
    src: typeof node.attrs.src === "string" && node.attrs.src ? node.attrs.src : null,
    alt: typeof node.attrs.alt === "string" ? node.attrs.alt : "",
    caption: "",
  };
  const upload = useContext(BlockUploadContext);
  const editable = editor.isEditable;
  return (
    <NodeViewWrapper className={frameClass(selected)}>
      {editable && (
        <BlockBar name="Image + texte" onDelete={deleteNode}>
          <div role="group" aria-label="Place de la photo" className="flex gap-1">
            {PHOTO_SIDES.map((value) => (
              <BarButton
                key={value}
                pressed={side === value}
                onClick={() => updateAttributes({ side: value })}
              >
                {value === "left" ? "Photo à gauche" : "Photo à droite"}
              </BarButton>
            ))}
          </div>
        </BlockBar>
      )}
      <div data-block={IMAGE_TEXT} data-side={side}>
        <NodeViewContent className="blog-block-text min-w-0" />
        <figure {...UI} contentEditable={false}>
          <PhotoSlot
            photo={photo}
            emptyShape="aspect-[4/3]"
            editable={editable}
            upload={upload}
            onChange={updateAttributes}
          />
        </figure>
      </div>
    </NodeViewWrapper>
  );
}

function PhotosView({ node, editor, selected, getPos, deleteNode }: ReactNodeViewProps) {
  const upload = useContext(BlockUploadContext);
  const editable = editor.isEditable;

  /** Changes one photo of the block as it is now: an upload can end after other changes. */
  function setPhoto(index: number, change: Partial<BlockPhoto>) {
    editor.commands.command(({ tr }) => {
      const pos = getPos();
      const current = typeof pos === "number" ? tr.doc.nodeAt(pos) : null;
      if (pos === undefined || current?.type.name !== PhotosNode.name) return false;
      const photos = photosOf(current);
      photos[index] = { ...photos[index]!, ...change };
      tr.setNodeMarkup(pos, undefined, { ...current.attrs, photos });
      return true;
    });
  }

  return (
    <NodeViewWrapper className={frameClass(selected)}>
      {editable && <BlockBar name="Deux photos" onDelete={deleteNode} />}
      <div data-block={PHOTOS}>
        {photosOf(node).map((photo, index) => {
          const which = `${index + 1} sur 2`;
          return (
            <figure key={index} {...UI} contentEditable={false}>
              <PhotoSlot
                photo={photo}
                which={which}
                emptyShape="aspect-[4/5]"
                editable={editable}
                upload={upload}
                onChange={(change) => setPhoto(index, change)}
              />
              {editable ? (
                <CaptionInput
                  value={photo.caption}
                  label={`Légende de la photo (${which})`}
                  onChange={(caption) => setPhoto(index, { caption })}
                />
              ) : (
                photo.caption && <figcaption>{photo.caption}</figcaption>
              )}
            </figure>
          );
        })}
      </div>
    </NodeViewWrapper>
  );
}

/** "Image + texte" in the editor (its photo uploaded through BlockUploadContext). */
export const ImageTextBlock = ImageTextNode.extend({
  addNodeView() {
    return ReactNodeViewRenderer(ImageTextView, { stopEvent });
  },
});

/** "Deux photos" in the editor (its photos uploaded through BlockUploadContext). */
export const PhotosBlock = PhotosNode.extend({
  addNodeView() {
    return ReactNodeViewRenderer(PhotosView, { stopEvent });
  },
});
