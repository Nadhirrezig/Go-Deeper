// "Prepare translation" (Code node, Run Once for All Items).
// The English post as four texts for the translation workflow, which translates one text at a
// time. The article's paragraphs go as <p>…</p> so the translation keeps them apart.
const post = $("Validate Blog Post Format").first().json.validatedPost;
const escapeHtml = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const paragraphs = String(post.content || "")
  .split(/\n\s*\n/)
  .map((paragraph) => paragraph.trim())
  .filter(Boolean);

return [
  { json: { field: "title", text: String(post.title || "") } },
  { json: { field: "description", text: String(post.description || "") } },
  { json: { field: "labels", text: (post.labels || []).join(", ") } },
  {
    json: {
      field: "content",
      text: paragraphs.map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join(""),
    },
  },
].filter((item) => item.json.text.trim());
