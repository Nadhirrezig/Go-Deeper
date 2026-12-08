"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import type { BlockKind } from "../../lib/blog/blocks";

/**
 * The editor's "+" menu (D3): the blocks a post is made of, each with a small drawing of how it
 * looks. It adds the chosen block after the one holding the cursor (rich-text-editor.tsx).
 */

/** What the menu adds: a block, or an image (its photo is asked for first). */
export type BlockChoice = BlockKind | "image";

interface Choice {
  kind: BlockChoice;
  name: string;
  /** Needs a photo: offered only when the editor can upload one. */
  photo?: boolean;
  thumb: ReactNode;
}

/** A line of text in a drawing. */
const line = (x: number, y: number, width: number, height = 3) => (
  <rect x={x} y={y} width={width} height={height} rx={height / 2} fill="currentColor" />
);

/** A photo in a drawing: a frame with a hill and a sun. */
const picture = (x: number, y: number, width: number, height: number) => (
  <g>
    <rect
      x={x}
      y={y}
      width={width}
      height={height}
      rx={3}
      fill="currentColor"
      fillOpacity={0.12}
      stroke="currentColor"
      strokeOpacity={0.45}
    />
    <path
      d={`M${x + 2} ${y + height - 3} l${width * 0.3} -${height * 0.4} l${width * 0.2} ${height * 0.22} l${width * 0.15} -${height * 0.14} L${x + width - 2} ${y + height - 3} Z`}
      fill="currentColor"
      fillOpacity={0.45}
    />
    <circle
      cx={x + width * 0.72}
      cy={y + height * 0.3}
      r={Math.min(width, height) * 0.09}
      fill="currentColor"
      fillOpacity={0.45}
    />
  </g>
);

const drawing = (children: ReactNode) => (
  <svg viewBox="0 0 64 44" className="h-11 w-16" aria-hidden="true">
    <g fillOpacity={0.55}>{children}</g>
  </svg>
);

export const BLOCK_CHOICES: Choice[] = [
  {
    kind: "paragraph",
    name: "Texte",
    thumb: drawing(
      <>
        {line(6, 9, 52)}
        {line(6, 16, 48)}
        {line(6, 23, 52)}
        {line(6, 30, 32)}
      </>,
    ),
  },
  {
    kind: "heading2",
    name: "Titre de section",
    thumb: drawing(
      <>
        {line(6, 7, 40, 6)}
        {line(6, 19, 52)}
        {line(6, 26, 48)}
        {line(6, 33, 30)}
      </>,
    ),
  },
  {
    kind: "heading3",
    name: "Sous-titre de section",
    thumb: drawing(
      <>
        {line(6, 8, 30, 4.5)}
        {line(6, 19, 52)}
        {line(6, 26, 48)}
        {line(6, 33, 30)}
      </>,
    ),
  },
  {
    kind: "bulletList",
    name: "Liste à puces",
    thumb: drawing(
      <>
        {[11, 21, 31].map((y) => (
          <circle key={y} cx={9} cy={y} r={2.3} fill="currentColor" />
        ))}
        {line(15, 9.5, 42)}
        {line(15, 19.5, 36)}
        {line(15, 29.5, 40)}
      </>,
    ),
  },
  {
    kind: "orderedList",
    name: "Liste numérotée",
    thumb: drawing(
      <>
        {["1", "2", "3"].map((n, i) => (
          <text key={n} x={5} y={14 + i * 10} fontSize={8} fontWeight={700} fill="currentColor">
            {n}
          </text>
        ))}
        {line(15, 9.5, 42)}
        {line(15, 19.5, 36)}
        {line(15, 29.5, 40)}
      </>,
    ),
  },
  {
    kind: "blockquote",
    name: "Citation",
    thumb: drawing(
      <>
        <rect x={6} y={8} width={3} height={28} rx={1.5} fill="currentColor" />
        {line(14, 11, 44)}
        {line(14, 19, 40)}
        {line(14, 27, 30)}
      </>,
    ),
  },
  {
    kind: "image",
    name: "Image",
    photo: true,
    thumb: drawing(picture(8, 6, 48, 32)),
  },
  {
    kind: "imageText",
    name: "Image + texte",
    photo: true,
    thumb: drawing(
      <>
        {picture(4, 8, 26, 28)}
        {line(35, 12, 25)}
        {line(35, 19, 22)}
        {line(35, 26, 25)}
        {line(35, 33, 16)}
      </>,
    ),
  },
  {
    kind: "photos",
    name: "Deux photos",
    photo: true,
    thumb: drawing(
      <>
        {picture(4, 5, 27, 27)}
        {picture(33, 5, 27, 27)}
        {line(4, 36, 18)}
        {line(33, 36, 18)}
      </>,
    ),
  },
];

/** The menu shows three blocks a row: the arrows move along the rows and the columns. */
const COLUMNS = 3;

/**
 * The menu, open: focus on its first block; arrows, Home / End, Enter; Escape closes it and goes
 * back to the button that opened it; Tab or a click elsewhere closes it. Render it in the same
 * element as that button (a click on the button is not "elsewhere").
 */
export function BlockMenu({
  id,
  className = "",
  photos,
  onPick,
  onClose,
}: {
  id: string;
  /** Where the menu stands, next to its button (Tailwind classes). */
  className?: string;
  /** Offers the blocks that hold photos (the editor can upload them). */
  photos: boolean;
  onPick: (kind: BlockChoice) => void;
  /** `back`: the focus goes back to the button that opened the menu. */
  onClose: (back: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const onPointerDown = (event: PointerEvent) => {
      const area = menu.current?.parentElement;
      if (area && !area.contains(event.target as Node)) close.current(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => {
      event.preventDefault();
      if (index >= 0 && index < items.length) items[index]!.focus();
    };
    if (event.key === "ArrowRight") go(at + 1);
    else if (event.key === "ArrowLeft") go(at - 1);
    else if (event.key === "ArrowDown") go(at + COLUMNS);
    else if (event.key === "ArrowUp") go(at - COLUMNS);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(items.length - 1);
    else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    } else if (event.key === "Tab") onClose(false);
  };

  return (
    <div
      ref={menu}
      id={id}
      role="menu"
      aria-label="Ajouter un bloc"
      onKeyDown={onKeyDown}
      className={`glass absolute z-40 grid w-[19.5rem] grid-cols-3 gap-1 rounded-2xl p-2 ${className}`}
    >
      {BLOCK_CHOICES.filter((choice) => photos || !choice.photo).map((choice) => (
        <button
          key={choice.kind}
          type="button"
          role="menuitem"
          tabIndex={-1}
          onClick={() => onPick(choice.kind)}
          className="flex flex-col items-center gap-1.5 rounded-xl px-1 py-2 text-center text-xs leading-tight font-medium text-zinc-700 transition hover:bg-zinc-900/5 focus:bg-zinc-900/5"
        >
          <span className="grid h-12 w-[4.5rem] place-items-center rounded-lg bg-white/85 text-zinc-600 ring-1 ring-zinc-900/10">
            {choice.thumb}
          </span>
          {choice.name}
        </button>
      ))}
    </div>
  );
}
