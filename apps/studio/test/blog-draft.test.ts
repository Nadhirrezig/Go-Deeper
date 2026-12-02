import { describe, expect, it } from "vitest";
import { checkBlogDraft } from "../lib/blog/draft";

const version = (changes: Record<string, unknown> = {}) => ({
  locale: "fr",
  title: "  Guide du visa  ",
  slug: "guide-du-visa",
  description: "",
  labels: [" Schengen ", "", "Guide"],
  date: "2026-12-02",
  content: "<p>x</p>",
  ...changes,
});

describe("checkBlogDraft", () => {
  it("accepts a draft with a title and a slug, and trims it", () => {
    const result = checkBlogDraft({ site: "vipvisa", versions: [version()] });
    expect(result).toEqual({
      ok: true,
      draft: {
        groupId: undefined,
        site: "vipvisa",
        versions: [
          {
            id: undefined,
            updatedAt: undefined,
            locale: "fr",
            title: "Guide du visa",
            slug: "guide-du-visa",
            description: "",
            labels: ["Schengen", "Guide"],
            date: "2026-12-02",
            content: "<p>x</p>",
          },
        ],
      },
    });
  });

  it("explains each wrong field, per language", () => {
    const result = checkBlogDraft({
      site: "goexperience",
      versions: [
        version({ title: " ", slug: "Guide Visa", date: "2026-02-30" }),
        version({
          locale: "en",
          title: "x".repeat(201),
          description: "d".repeat(501),
          labels: Array.from({ length: 11 }, (_, i) => `l${i}`),
        }),
      ],
    });
    expect(result).toEqual({
      ok: false,
      errors: {
        versions: {
          fr: {
            title: "Le titre est obligatoire.",
            slug: "Lien invalide : lettres minuscules sans accents, chiffres et tirets (120 au plus).",
            date: "Date invalide.",
          },
          en: {
            title: "Le titre dépasse 200 caractères.",
            description: "La description dépasse 500 caractères.",
            labels: "10 étiquettes au plus.",
          },
        },
      },
    });
  });

  it("needs at least one version", () => {
    expect(checkBlogDraft({ site: "vipvisa", versions: [] })).toEqual({
      ok: false,
      errors: { form: "Ajoutez au moins une version, française ou anglaise." },
    });
  });

  it("refuses anything that is not a draft", () => {
    const unreadable = { ok: false, errors: { form: "Article illisible : rechargez la page." } };
    expect(checkBlogDraft(null)).toEqual(unreadable);
    expect(checkBlogDraft({ site: "other", versions: [version()] })).toEqual(unreadable);
    expect(checkBlogDraft({ site: "vipvisa", versions: [version(), version()] })).toEqual(
      unreadable,
    );
    expect(checkBlogDraft({ site: "vipvisa", versions: [version({ labels: "a,b" })] })).toEqual(
      unreadable,
    );
    expect(checkBlogDraft({ site: "vipvisa", versions: [version({ locale: "de" })] })).toEqual(
      unreadable,
    );
  });
});
