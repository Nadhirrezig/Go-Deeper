"use client";

import type { BlogLocale } from "@vipgroup/shared";
import { useId } from "react";
import { versionName } from "../../lib/blog/draft";
import { buttonClass } from "../ui/button";

/** Which way a translation goes. */
export interface TranslationDirection {
  from: BlogLocale;
  to: BlogLocale;
}

const SHORT: Record<BlogLocale, string> = { fr: "FR", en: "EN" };
const INTO: Record<BlogLocale, string> = { fr: "en français", en: "en anglais" };

/**
 * Where the one "Traduire" button goes: the version on screen into the other language, or, when
 * the version on screen has no title yet, the other one into it. Null while neither has a title.
 */
export function translationDirection(
  titles: Partial<Record<BlogLocale, string>>,
  onScreen: BlogLocale,
): TranslationDirection | null {
  const otherLocale: BlogLocale = onScreen === "fr" ? "en" : "fr";
  if (titles[onScreen]?.trim()) return { from: onScreen, to: otherLocale };
  if (titles[otherLocale]?.trim()) return { from: otherLocale, to: onScreen };
  return null;
}

/**
 * The blog editor's translation button, the only one: "Traduire  FR → EN". Its accessible name says
 * the whole direction ("Traduire la version française en anglais").
 */
export function TranslateButton({
  direction,
  translating,
  disabled = false,
  onTranslate,
}: {
  direction: TranslationDirection | null;
  translating: boolean;
  disabled?: boolean;
  onTranslate: (direction: TranslationDirection) => void;
}) {
  const hintId = useId();
  const name = direction
    ? `Traduire ${versionName(direction.from)} ${INTO[direction.to]}`
    : "Traduire";
  return (
    <div className="flex items-center gap-2">
      {!direction && (
        <p id={hintId} className="text-xs text-muted-foreground">
          Écrivez d’abord un titre pour pouvoir traduire.
        </p>
      )}
      <button
        type="button"
        className={buttonClass.secondary}
        aria-label={translating ? "Traduction en cours" : name}
        aria-describedby={direction ? undefined : hintId}
        title={translating ? undefined : name}
        disabled={disabled || translating || !direction}
        onClick={() => direction && onTranslate(direction)}
      >
        {translating ? (
          "Traduction…"
        ) : (
          <>
            Traduire
            {direction && (
              <span aria-hidden="true" className="text-xs font-normal text-muted-foreground">
                {SHORT[direction.from]} → {SHORT[direction.to]}
              </span>
            )}
          </>
        )}
      </button>
    </div>
  );
}
