// "Build drafts" (Code node, Run Once for All Items).
// The English post and its French translation as the two drafts the studio expects: slug base
// and reading time made as the studio makes them. The French version is left out when its title
// or text could not be translated; the team then translates it in the studio.
const post = $("Validate Blog Post Format").first().json.validatedPost;

const clip = (text, max) =>
  String(text || "")
    .trim()
    .slice(0, max)
    .trim();
const paragraphsOf = (text) =>
  String(text || "")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .join("\n\n");
const labelsOf = (labels) =>
  labels
    .map((label) => clip(label, 50))
    .filter(Boolean)
    .slice(0, 10);
// The studio's slug rule: lowercase without accents, 110 characters at most, "article" if empty.
const slugBase = (title) =>
  String(title)
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 110)
    .replace(/-+$/, "") || "article";
// The studio's reading time: 200 words a minute, 1 at least.
const readTime = (text, locale) => {
  const minutes = Math.max(1, Math.ceil(text.split(/\s+/).filter(Boolean).length / 200));
  return locale === "fr" ? `${minutes} min de lecture` : `${minutes} min read`;
};
const isDay = (day) =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) &&
  new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day;

// The translation workflow answers { language, output }, also as { output: {…} } or [ {…} ].
function readAnswer(answer) {
  let value = Array.isArray(answer) ? answer[0] : answer;
  if (value && typeof value.output === "object" && value.output !== null) value = value.output;
  if (!value || typeof value.output !== "string" || value.error) return null;
  return {
    language: String(value.language || "")
      .trim()
      .toLowerCase(),
    output: value.output.replace(/^\s*detected language\s*:[^\n]*\n+/i, "").trim(),
  };
}
// The translated article back to plain paragraphs (n8n's posts are text, never HTML).
const htmlToText = (html) =>
  paragraphsOf(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|h[1-6]|li|blockquote|div)>/gi, "\n\n")
      .replace(/<[^>]*>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&"),
  );

const enTitle = clip(post.title, 200);
const enContent = paragraphsOf(post.content);
const versions = {
  en: {
    title: enTitle,
    description: clip(post.description, 500),
    labels: labelsOf(post.labels || []),
    content: enContent,
    readTime: readTime(enContent, "en"),
    slugBase: slugBase(enTitle),
  },
};

// Each answer is traced back to the text it translates (an error answer too).
const french = {};
$input.all().forEach((item, index) => {
  const field = $("Prepare translation").itemMatching(index).json.field;
  const answer = readAnswer(item.json);
  if (answer && answer.output && !french[field]) french[field] = answer;
});
const english = (field) => ["en", "english", "anglais"].includes(french[field]?.language);
let frenchNote = "added";
if (!french.title || !french.content)
  frenchNote = "skipped: the title or the text was not translated";
else if (english("title") || english("content"))
  frenchNote = "skipped: the translation came back in English";
else {
  const frTitle = clip(french.title.output, 200);
  const frContent = htmlToText(french.content.output);
  if (!frTitle || !frContent) frenchNote = "skipped: the translation came back empty";
  else
    versions.fr = {
      title: frTitle,
      description: clip(french.description?.output, 500),
      labels: labelsOf((french.labels?.output || "").split(",")),
      content: frContent,
      readTime: readTime(frContent, "fr"),
      slugBase: slugBase(frTitle),
    };
}

const today = new Date().toISOString().slice(0, 10);
return [
  {
    json: {
      draft: { date: isDay(String(post.date)) ? post.date : today, versions },
      french: frenchNote,
    },
  },
];
