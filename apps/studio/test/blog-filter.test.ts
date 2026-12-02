import { describe, expect, it } from "vitest";
import { blogListHref, hasBlogFilter, parseBlogFilter } from "../lib/blog/filter";

describe("parseBlogFilter", () => {
  it("reads the known values", () => {
    expect(parseBlogFilter({ site: "vipvisa", status: "draft", source: "n8n", page: "3" })).toEqual(
      { site: "vipvisa", status: "draft", source: "n8n", page: 3 },
    );
  });

  it("ignores unknown values and bad pages", () => {
    expect(parseBlogFilter({ site: "other", status: "online", source: "x", page: "0" })).toEqual({
      site: undefined,
      status: undefined,
      source: undefined,
      page: 1,
    });
    expect(parseBlogFilter({ page: "2.5" }).page).toBe(1);
    expect(parseBlogFilter({ page: "abc" }).page).toBe(1);
    expect(parseBlogFilter({}).page).toBe(1);
  });

  it("takes the first of repeated values", () => {
    expect(parseBlogFilter({ site: ["goexperience", "vipvisa"] }).site).toBe("goexperience");
  });
});

describe("blogListHref", () => {
  const filter = parseBlogFilter({ site: "vipvisa", status: "draft", page: "4" });

  it("keeps the other filters and goes back to page 1 when a filter changes", () => {
    expect(blogListHref(filter, { source: "studio" })).toBe(
      "/blogs?site=vipvisa&status=draft&source=studio",
    );
  });

  it("removes a filter set to undefined", () => {
    expect(blogListHref(filter, { site: undefined })).toBe("/blogs?status=draft");
  });

  it("changes only the page when asked for a page", () => {
    expect(blogListHref(filter, { page: 5 })).toBe("/blogs?site=vipvisa&status=draft&page=5");
    expect(blogListHref(filter, { page: 1 })).toBe("/blogs?site=vipvisa&status=draft");
  });

  it("is /blogs without filters", () => {
    expect(blogListHref(parseBlogFilter({}), {})).toBe("/blogs");
    expect(hasBlogFilter(parseBlogFilter({}))).toBe(false);
    expect(hasBlogFilter(filter)).toBe(true);
  });
});
