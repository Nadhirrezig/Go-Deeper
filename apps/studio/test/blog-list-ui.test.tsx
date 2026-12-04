// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BlogFilters } from "../components/blog/blog-filters";
import { BlogPagination } from "../components/blog/blog-pagination";
import { BlogPostList } from "../components/blog/blog-post-list";
import { BLOG_PAGE_SIZE, parseBlogFilter } from "../lib/blog/filter";
import type { BlogPostSummary } from "../lib/blog/posts";

afterEach(cleanup);

const post: BlogPostSummary = {
  groupId: "g1",
  site: "vipvisa",
  source: "n8n",
  title: "Guide du visa Schengen",
  date: "2026-11-05",
  updatedAt: "2026-11-06T08:30:00.000Z",
  versions: [
    {
      id: "a",
      locale: "fr",
      status: "draft",
      slug: "guide-visa",
      title: "Guide du visa Schengen",
      pending: false,
    },
    {
      id: "b",
      locale: "en",
      status: "published",
      slug: "visa-guide",
      title: "Schengen visa guide",
      pending: true,
    },
  ],
};

describe("BlogPostList", () => {
  it("shows the title, site, source, date and each version's status and changes", () => {
    render(<BlogPostList posts={[post]} />);
    const title = screen.getByText("Guide du visa Schengen");
    expect(title.getAttribute("lang")).toBe("fr");
    expect(screen.getByText(/VIP Visa · n8n · 5 nov\. 2026/)).toBeTruthy();
    const versions = within(screen.getByRole("list", { name: "Versions" }));
    expect(versions.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "FR · Brouillon",
      "EN · En ligne · modifié",
    ]);
  });
});

describe("BlogFilters", () => {
  it("marks the active filters and links each choice, keeping the others", () => {
    render(
      <BlogFilters filter={parseBlogFilter({ site: "vipvisa", status: "draft", page: "3" })} />,
    );
    const site = within(screen.getByRole("group", { name: "Site" }));
    expect(site.getByRole("link", { name: "VIP Visa" }).getAttribute("aria-current")).toBe("true");
    expect(site.getByRole("link", { name: "Tous" }).getAttribute("aria-current")).toBeNull();
    expect(site.getByRole("link", { name: "GO Experience" }).getAttribute("href")).toBe(
      "/blogs?site=goexperience&status=draft",
    );
    const source = within(screen.getByRole("group", { name: "Source" }));
    expect(source.getByRole("link", { name: "Toutes" }).getAttribute("aria-current")).toBe("true");
    expect(source.getByRole("link", { name: "Studio" }).getAttribute("href")).toBe(
      "/blogs?site=vipvisa&status=draft&source=studio",
    );
  });
});

describe("BlogPagination", () => {
  it("shows nothing when one page holds everything", () => {
    const { container } = render(
      <BlogPagination filter={parseBlogFilter({})} total={BLOG_PAGE_SIZE} />,
    );
    expect(container.textContent).toBe("");
  });

  it("links the previous and next pages", () => {
    render(
      <BlogPagination
        filter={parseBlogFilter({ site: "vipvisa", page: "2" })}
        total={BLOG_PAGE_SIZE * 2 + 1}
      />,
    );
    expect(screen.getByText("Page 2 sur 3")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Précédent" }).getAttribute("href")).toBe(
      "/blogs?site=vipvisa",
    );
    expect(screen.getByRole("link", { name: "Suivant" }).getAttribute("href")).toBe(
      "/blogs?site=vipvisa&page=3",
    );
  });

  it("shows nothing past the last page", () => {
    const { container } = render(
      <BlogPagination filter={parseBlogFilter({ page: "9" })} total={BLOG_PAGE_SIZE * 3} />,
    );
    expect(container.textContent).toBe("");
  });

  it("has no Suivant on the last page", () => {
    render(<BlogPagination filter={parseBlogFilter({ page: "3" })} total={BLOG_PAGE_SIZE * 3} />);
    expect(screen.queryByRole("link", { name: "Suivant" })).toBeNull();
    expect(screen.getByRole("link", { name: "Précédent" })).toBeTruthy();
  });
});
