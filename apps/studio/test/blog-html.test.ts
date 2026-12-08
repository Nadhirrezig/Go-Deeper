import { describe, expect, it } from "vitest";
import { cleanBlogHtml, readTime, textToHtml } from "../lib/blog/html";

describe("cleanBlogHtml", () => {
  it("keeps what the editor makes", () => {
    const html =
      "<h2>Docs</h2><p>A <strong>b</strong> <em>c</em> <u>d</u> <s>e</s> <code>f</code></p>" +
      "<ul><li>one</li></ul><ol><li>two</li></ol><blockquote><p>q</p></blockquote><hr>" +
      '<p><a href="https://vipvisa.tn">link</a></p>';
    expect(cleanBlogHtml(html)).toBe(
      "<h2>Docs</h2><p>A <strong>b</strong> <em>c</em> <u>d</u> <s>e</s> <code>f</code></p>" +
        "<ul><li>one</li></ul><ol><li>two</li></ol><blockquote><p>q</p></blockquote><hr />" +
        '<p><a href="https://vipvisa.tn">link</a></p>',
    );
  });

  it("removes scripts, styles, event handlers and unsafe links", () => {
    const html =
      '<p onclick="x()" style="color:red">Hi<script>alert(1)</script></p>' +
      '<img src="x" onerror="alert(1)"><a href="javascript:alert(1)">bad</a>' +
      '<a href="//evil.example">rel</a><iframe src="https://x"></iframe>';
    expect(cleanBlogHtml(html)).toBe("<p>Hi</p><a>bad</a><a>rel</a>");
  });

  it("maps pasted tags to the editor's", () => {
    expect(cleanBlogHtml("<h1>T</h1><h4>S</h4><b>b</b><i>i</i>")).toBe(
      "<h2>T</h2><h3>S</h3><strong>b</strong><em>i</em>",
    );
  });

  it("drops the editor's empty paragraphs at the end only", () => {
    expect(cleanBlogHtml("<p>a</p><p></p><p>b</p><p></p><p><br></p>")).toBe(
      "<p>a</p><p></p><p>b</p>",
    );
    expect(cleanBlogHtml("<p></p>")).toBe("");
  });

  it("keeps the site's own images only, with their description", () => {
    const id = "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11";
    const html =
      `<p>a</p><img src="/api/r2/blog/${id}.webp" alt="Carte" title="t" width="9">` +
      `<img src="https://evil.example/x.png"><img src="/blog-media/vipvisa/${id}.webp">` +
      `<img src="data:image/png;base64,AAAA"><img src="/api/r2/blog/${id}.png">`;
    expect(cleanBlogHtml(html)).toBe(`<p>a</p><img src="/api/r2/blog/${id}.webp" alt="Carte" />`);
  });

  it("makes new-tab links safe", () => {
    expect(cleanBlogHtml('<a href="https://x.com" target="_blank" rel="nofollow">x</a>')).toBe(
      '<a href="https://x.com" target="_blank" rel="noopener noreferrer">x</a>',
    );
  });
});

describe("textToHtml", () => {
  it("turns n8n's paragraphs into <p>, escaping the text", () => {
    expect(textToHtml("First <b>para</b>.\n\nSecond\nline.\n\n\n  Third & last.  ")).toBe(
      "<p>First &lt;b&gt;para&lt;/b&gt;.</p><p>Second<br>line.</p><p>Third &amp; last.</p>",
    );
  });
});

describe("readTime", () => {
  it("counts 200 words a minute, one at least, in the post's language", () => {
    const words = (n: number) => `<p>${Array.from({ length: n }, () => "mot").join(" ")}</p>`;
    expect(readTime(words(10), "fr")).toBe("1 min de lecture");
    expect(readTime(words(401), "en")).toBe("3 min read");
    expect(readTime("<p></p>", "en")).toBe("1 min read");
  });
});

describe("cleanBlogHtml: layout blocks (D2)", () => {
  const img = (id: string) => `/api/r2/blog/${id}.webp`;
  const A = "6f1c1a52-8f6e-4f0a-9a43-2f1d3c7f0a11";

  it("keeps the blocks as the editor writes them", () => {
    const html =
      `<div data-block="image-text" data-side="right"><div><h2>T</h2><p>x</p></div>` +
      `<figure><img src="${img(A)}" alt="a"></figure></div>` +
      `<div data-block="photos"><figure><img src="${img(A)}" alt="b"><figcaption>c</figcaption></figure>` +
      `<figure></figure></div>`;
    expect(cleanBlogHtml(html)).toBe(html.replaceAll(/(<img [^>]*)>/g, "$1 />"));
  });

  it("keeps no other attribute or block, and no outside image", () => {
    expect(
      cleanBlogHtml(
        `<div data-block="carousel" class="x" style="color:red" onclick="y()"><p>a</p></div>` +
          `<div data-block="image-text" data-side="top" id="z"><div class="t"><p>b</p></div>` +
          `<figure class="f"><img src="https://evil.example/x.jpg"><figcaption style="x">c</figcaption></figure></div>`,
      ),
    ).toBe(
      `<div><p>a</p></div><div data-block="image-text" data-side="left"><div><p>b</p></div>` +
        `<figure><figcaption>c</figcaption></figure></div>`,
    );
  });
});
