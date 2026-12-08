// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { DevicePreview } from "../components/blog/device-view";
import { PostHero } from "../components/blog/post-hero";

afterEach(cleanup);

const COVER = "/blog-media/vipvisa/6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11.webp";

describe("PostHero: the cover as the post's header (editor and preview)", () => {
  it("puts the labels, the title and the meta on the photo", () => {
    render(
      <PostHero
        cover={COVER}
        labels={["Schengen", "Guide"]}
        title={<h1 className="post-hero-title">Le visa Schengen</h1>}
        meta="3 déc. 2026 · 4 min de lecture"
      />,
    );
    const hero = document.querySelector<HTMLElement>(".post-hero")!;
    expect(hero.hasAttribute("data-cover")).toBe(true);
    // The preview's photo is decorative: the title says what the post is.
    const photo = hero.querySelector("img")!;
    expect([photo.getAttribute("src"), photo.getAttribute("alt")]).toEqual([COVER, ""]);
    const labels = screen.getByRole("list", { name: "Étiquettes de l’article" });
    expect(
      within(labels)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Schengen", "Guide"]);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Le visa Schengen");
    expect(screen.getByText("3 déc. 2026 · 4 min de lecture")).toBeTruthy();
  });

  it("without a photo, labels or meta, shows the title alone", () => {
    render(<PostHero cover={null} labels={[]} title={<h1>Sans photo</h1>} meta="" />);
    const hero = document.querySelector<HTMLElement>(".post-hero")!;
    expect(hero.hasAttribute("data-cover")).toBe(false);
    expect(hero.querySelector("img, ul, .post-hero-meta")).toBeNull();
    expect(hero.textContent).toBe("Sans photo");
  });
});

describe("DevicePreview: the preview's computer / phone switch", () => {
  it("shows the post at a computer's width first, then at a phone's", async () => {
    const user = userEvent.setup();
    render(
      <DevicePreview>
        <article>Article</article>
      </DevicePreview>,
    );
    const frame = () => screen.getByText("Article").parentElement!.getAttribute("data-device");
    expect(frame()).toBe("computer");
    await user.click(screen.getByRole("button", { name: "Téléphone" }));
    expect(frame()).toBe("phone");
    expect(screen.getByRole("button", { name: "Téléphone" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Ordinateur" }));
    expect(frame()).toBe("computer");
  });
});
