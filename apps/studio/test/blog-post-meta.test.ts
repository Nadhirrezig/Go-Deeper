import { describe, expect, it } from "vitest";
import { readTime } from "../lib/blog/html";
import {
  estimateReadTime,
  heroMeta,
  labelList,
  postDate,
  readTimeLabel,
} from "../lib/blog/post-meta";

describe("post-meta: what the cover shows", () => {
  it("reads 200 words a minute, 1 minute at least, as the server does", () => {
    expect(readTimeLabel(0, "fr")).toBe("1 min de lecture");
    expect(readTimeLabel(201, "en")).toBe("2 min read");
    const post = `<h2>Titre</h2>${"<p>un deux trois quatre</p>".repeat(100)}`;
    for (const locale of ["fr", "en"] as const) {
      expect(estimateReadTime(post, locale)).toBe(readTime(post, locale));
    }
    expect(estimateReadTime(`<p>${"mot&nbsp;".repeat(250)}</p>`, "fr")).toBe("2 min de lecture");
  });

  it("writes the date in the version's language, whatever the time zone", () => {
    expect(postDate("2026-12-03", "fr")).toBe("3 déc. 2026");
    expect(postDate("2026-12-03", "en")).toBe("3 Dec 2026");
    expect(postDate("", "fr")).toBe("");
    expect(postDate("2026-02-31", "fr")).toBe("");
    expect(postDate("03/12/2026", "fr")).toBe("");
  });

  it("joins the date and the reading time, without what is missing", () => {
    expect(heroMeta("2026-12-03", "4 min de lecture", "fr")).toBe("3 déc. 2026 · 4 min de lecture");
    expect(heroMeta("", "4 min read", "en")).toBe("4 min read");
  });

  it("splits the labels as the post saves them", () => {
    expect(labelList("Schengen, , Guide ,")).toEqual(["Schengen", "Guide"]);
    expect(labelList("")).toEqual([]);
  });
});
