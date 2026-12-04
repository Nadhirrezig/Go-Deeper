import { readFileSync } from "node:fs";
import { slugify } from "@vipgroup/shared";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BlogVersionDraft } from "../lib/blog/draft";
import { getBlogPostGroup, saveBlogPostDraft } from "../lib/blog/editor";
import { toEditorPost } from "../lib/blog/editor-view";
import { parseBlogFilter } from "../lib/blog/filter";
import { readTime, textToHtml } from "../lib/blog/html";
import { listBlogPosts } from "../lib/blog/posts";
import { migrateBlog } from "../lib/blog/schema";

/**
 * The VIP VISA n8n workflow's new steps (B8), run as n8n runs them: the two Code nodes with a
 * stand-in for n8n's `$` / `$input`, and the Postgres node's query on a real server when
 * TEST_DATABASE_URL is set. The studio must then read the drafts as one n8n post.
 */
const DIR = new URL("../../../docs/n8n/vipvisa-blog-drafts/", import.meta.url);
const source = (file: string) => readFileSync(new URL(file, DIR), "utf8");

interface Item {
  json: Record<string, unknown>;
  pairedItem?: { item: number };
}

/** Runs a Code node ("Run Once for All Items") on `input`, with earlier nodes' output. */
function runCodeNode(file: string, nodes: Record<string, Item[]>, input: Item[] = []): Item[] {
  const $ = (name: string) => {
    const items = nodes[name];
    if (!items) throw new Error(`no node "${name}"`);
    return {
      first: () => items[0]!,
      all: () => items,
      itemMatching: (index: number) => items[input[index]!.pairedItem!.item]!,
    };
  };
  const $input = { all: () => input, first: () => input[0]! };
  return new Function("$", "$input", source(file))($, $input) as Item[];
}

const post = (changes: Record<string, unknown> = {}) => ({
  title: "Schengen visa: the 2027 rules",
  description: "What changes for Tunisian travellers.",
  content: "First paragraph.\n\nSecond <one> & more.\nSame paragraph.\n\n",
  author: "VIP VISA Editorial",
  labels: ["Schengen", "Guide"],
  slug: "ignored",
  date: "2026-12-04",
  readTime: "4 min read",
  ...changes,
});
const validated = (changes?: Record<string, unknown>): Item[] => [
  { json: { validatedPost: post(changes) } },
];

/** What "Translate to French" gives for each text: answers in the order of the texts. */
function translate(prepared: Item[], answer: (field: string, text: string) => unknown): Item[] {
  return prepared.map((item, index) => ({
    json: answer(item.json.field as string, item.json.text as string) as Record<string, unknown>,
    pairedItem: { item: index },
  }));
}

const FRENCH: Record<string, string> = {
  title: "Visa Schengen : les règles de 2027",
  description: "Ce qui change pour les voyageurs tunisiens.",
  labels: "Schengen, Guide pratique, ",
  content: "<p>Premier paragraphe.</p><p>Second &lt;un&gt; &amp; plus.<br>Même paragraphe.</p>",
};

function buildDrafts(
  changes?: Record<string, unknown>,
  answer: (field: string, text: string) => unknown = (field) => ({
    language: "French",
    output: FRENCH[field],
  }),
) {
  const nodes: Record<string, Item[]> = { "Validate Blog Post Format": validated(changes) };
  nodes["Prepare translation"] = runCodeNode("prepare-translation.js", nodes);
  const [result] = runCodeNode(
    "build-drafts.js",
    nodes,
    translate(nodes["Prepare translation"], answer),
  );
  return result!.json as {
    draft: { date: string; versions: Record<string, Record<string, unknown>> };
    french: string;
  };
}

/** The studio's slug base (editor.ts, freeSlug). */
const studioSlugBase = (title: string) =>
  slugify(title).slice(0, 110).replace(/-+$/, "") || "article";

describe("n8n blog drafts: code nodes", () => {
  it("gives the n8n assistant this tested code, unchanged", () => {
    const prompt = source("prompt.txt");
    for (const file of ["prepare-translation.js", "build-drafts.js", "save-drafts.sql"]) {
      expect(prompt).toContain(source(file));
    }
  });

  it("sends the four texts to translate, the article as escaped paragraphs", () => {
    const nodes = { "Validate Blog Post Format": validated() };
    expect(runCodeNode("prepare-translation.js", nodes).map((item) => item.json)).toEqual([
      { field: "title", text: "Schengen visa: the 2027 rules" },
      { field: "description", text: "What changes for Tunisian travellers." },
      { field: "labels", text: "Schengen, Guide" },
      {
        field: "content",
        text: "<p>First paragraph.</p><p>Second &lt;one&gt; &amp; more.<br>Same paragraph.</p>",
      },
    ]);
    const bare = { "Validate Blog Post Format": validated({ labels: [], description: " " }) };
    expect(runCodeNode("prepare-translation.js", bare).map((item) => item.json.field)).toEqual([
      "title",
      "content",
    ]);
  });

  it("builds both drafts as the studio would write them", () => {
    const { draft, french } = buildDrafts();
    expect(french).toBe("added");
    expect(draft.date).toBe("2026-12-04");
    expect(draft.versions.en).toEqual({
      title: "Schengen visa: the 2027 rules",
      description: "What changes for Tunisian travellers.",
      labels: ["Schengen", "Guide"],
      content: "First paragraph.\n\nSecond <one> & more.\nSame paragraph.",
      readTime: "1 min read",
      slugBase: "schengen-visa-the-2027-rules",
    });
    expect(draft.versions.fr).toEqual({
      title: "Visa Schengen : les règles de 2027",
      description: "Ce qui change pour les voyageurs tunisiens.",
      labels: ["Schengen", "Guide pratique"],
      content: "Premier paragraphe.\n\nSecond <un> & plus.\nMême paragraphe.",
      readTime: "1 min de lecture",
      slugBase: "visa-schengen-les-regles-de-2027",
    });
  });

  it("makes slugs and reading times exactly as the studio does", () => {
    const long = `${"Très long titre ".repeat(10)}fin`;
    for (const title of [long, "!!!", "Été 2027 — visa « D »", "  -Visa-  "]) {
      const { draft } = buildDrafts({ title });
      expect(draft.versions.en!.slugBase).toBe(studioSlugBase(title));
    }
    const content = Array.from({ length: 3 }, (_, n) => "word ".repeat(150) + n).join("\n\n");
    const { draft } = buildDrafts({ content });
    expect(draft.versions.en!.readTime).toBe(readTime(textToHtml(content), "en"));
    expect(draft.versions.en!.readTime).toBe("3 min read");
  });

  it("reads every answer shape of the translation workflow", () => {
    const shapes = [
      (output: string) => ({ language: "fr", output }),
      (output: string) => ({ output: { language: "français", output } }),
      (output: string) => [
        { language: "French", output: `Detected language: English\n\n${output}` },
      ],
    ];
    for (const shape of shapes) {
      const { draft } = buildDrafts(undefined, (field) => shape(FRENCH[field]!));
      expect(draft.versions.fr!.title).toBe("Visa Schengen : les règles de 2027");
    }
  });

  it("leaves the French version out when its title or text is missing or still English", () => {
    const failed = buildDrafts(undefined, (field) =>
      field === "content" ? { error: "timeout" } : { language: "fr", output: FRENCH[field] },
    );
    expect(failed.draft.versions.fr).toBeUndefined();
    expect(failed.french).toContain("skipped");
    const english = buildDrafts(undefined, (field) => ({
      language: field === "title" ? "English" : "fr",
      output: FRENCH[field],
    }));
    expect(english.draft.versions.fr).toBeUndefined();
    const empty = buildDrafts(undefined, (field) => ({
      language: "fr",
      output: field === "content" ? "<p> </p>" : FRENCH[field],
    }));
    expect(empty.french).toBe("skipped: the translation came back empty");
    const down = buildDrafts(undefined, () => ({ error: "The service is unavailable" }));
    expect(Object.keys(down.draft.versions)).toEqual(["en"]);
  });

  it("keeps a French version whose description could not be translated, to complete", () => {
    const { draft } = buildDrafts(undefined, (field) =>
      field === "description" ? { error: "x" } : { language: "fr", output: FRENCH[field] },
    );
    expect(draft.versions.fr).toMatchObject({ title: FRENCH.title, description: "" });
  });

  it("keeps the studio's limits and a real day", () => {
    const { draft } = buildDrafts({
      title: "T".repeat(250),
      labels: Array.from({ length: 12 }, (_, n) => `${"L".repeat(60)}${n}`),
      date: "2026-02-30",
    });
    expect(draft.versions.en!.title).toHaveLength(200);
    expect(draft.versions.en!.labels).toHaveLength(10);
    expect((draft.versions.en!.labels as string[])[0]).toHaveLength(50);
    expect(draft.date).toBe(new Date().toISOString().slice(0, 10));
  });
});

const url = process.env.TEST_DATABASE_URL;
const SCHEMA = "vgf_n8n_blog_drafts_test";

describe.skipIf(!url)("n8n blog drafts: Neon query (PostgreSQL)", () => {
  let pool: Pool;
  const save = async (draft: unknown) =>
    (
      await pool.query<{ group_id: string; locale: string; slug: string; title: string }>(
        source("save-drafts.sql"),
        [JSON.stringify(draft)],
      )
    ).rows;

  beforeAll(() => {
    pool = new Pool({ connectionString: url, options: `-c search_path=${SCHEMA}` });
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool.query(`CREATE SCHEMA ${SCHEMA}`);
    await migrateBlog(pool);
  });

  it("writes one post with a draft per language, which the studio opens as n8n's", async () => {
    const { draft } = buildDrafts();
    const saved = await save(draft);
    expect(saved.map(({ locale, slug }) => ({ locale, slug }))).toEqual([
      { locale: "en", slug: "schengen-visa-the-2027-rules" },
      { locale: "fr", slug: "visa-schengen-les-regles-de-2027" },
    ]);
    expect(saved[0]!.group_id).toBe(saved[1]!.group_id);

    const { rows } = await pool.query(
      `SELECT site, status, source, content_format, author, date::text AS date, read_time,
              labels, published_at, pending, cover_image
         FROM blog_posts ORDER BY locale`,
    );
    expect(rows[0]).toEqual({
      site: "vipvisa",
      status: "draft",
      source: "n8n",
      content_format: "text",
      author: "VIP VISA Editorial",
      date: "2026-12-04",
      read_time: "1 min read",
      labels: ["Schengen", "Guide"],
      published_at: null,
      pending: null,
      cover_image: null,
    });
    expect(rows[1]).toMatchObject({ read_time: "1 min de lecture", status: "draft" });

    const page = await listBlogPosts(pool, parseBlogFilter({ site: "vipvisa", status: "draft" }));
    expect(page.total).toBe(1);
    expect(page.posts[0]).toMatchObject({ title: FRENCH.title, source: "n8n" });

    const group = await getBlogPostGroup(pool, saved[0]!.group_id);
    const editor = toEditorPost(group!);
    expect(editor.source).toBe("n8n");
    expect(editor.versions.fr!.content).toBe(
      "<p>Premier paragraphe.</p><p>Second &lt;un&gt; &amp; plus.<br>Même paragraphe.</p>",
    );
    expect(editor.versions.en!.published).toBe(false);
  });

  it("numbers a slug its site and language already use, as the studio does", async () => {
    const { draft } = buildDrafts();
    await pool.query(
      `INSERT INTO blog_posts (slug, title, description, labels, content, author, date, read_time,
                               site, locale, status)
       VALUES ('schengen-visa-the-2027-rules', 'Other site', 'd', '[]', 'x', 'a', '2026-12-01',
               '1 min read', 'goexperience', 'en', 'draft')`,
    );
    expect((await save(draft)).map((row) => row.slug)).toEqual([
      "schengen-visa-the-2027-rules",
      "visa-schengen-les-regles-de-2027",
    ]);
    expect((await save(draft)).map((row) => row.slug)).toEqual([
      "schengen-visa-the-2027-rules-2",
      "visa-schengen-les-regles-de-2027-2",
    ]);
    expect((await save(draft)).map((row) => row.slug)).toEqual([
      "schengen-visa-the-2027-rules-3",
      "visa-schengen-les-regles-de-2027-3",
    ]);
  });

  it("writes the English draft alone when the translation failed", async () => {
    const { draft } = buildDrafts(undefined, () => ({ error: "down" }));
    expect((await save(draft)).map((row) => row.locale)).toEqual(["en"]);
  });

  it("lets the team edit the n8n draft in the studio", async () => {
    const [en] = await save(buildDrafts().draft);
    const group = await getBlogPostGroup(pool, en!.group_id);
    const versions = group!.versions.map((version): BlogVersionDraft => ({
      locale: version.locale,
      id: version.id,
      updatedAt: version.updatedAt,
      title: `${version.title} (relu)`,
      description: version.description,
      labels: version.labels,
      date: version.date,
      content: textToHtml(version.content),
    }));
    const result = await saveBlogPostDraft(pool, {
      groupId: en!.group_id,
      site: "vipvisa",
      versions,
    });
    expect(result.ok).toBe(true);
    const { rows } = await pool.query(
      "SELECT locale, slug, source, content_format, author FROM blog_posts ORDER BY locale",
    );
    expect(rows).toEqual([
      {
        locale: "en",
        slug: "schengen-visa-the-2027-rules-relu",
        source: "n8n",
        content_format: "html",
        author: "VIP Group",
      },
      {
        locale: "fr",
        slug: "visa-schengen-les-regles-de-2027-relu",
        source: "n8n",
        content_format: "html",
        author: "VIP Group",
      },
    ]);
  });
});
