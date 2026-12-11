# VipGroup App — Claude Code brief

Internal tool for the client **VIP Group** (GO Experience, VIP Visa, VIP Destinations), built by **SSI (Sécurités & Solutions Informatiques)**.

## Roles

- **Claude (chat)** directs: writes the plan and one step prompt at a time.
- **Claude Code (you)** implements exactly the current step, nothing beyond it.
- **Nadhir** validates each step against its checklist, reviews code, and owns UI polish.

Rules for you:
- Work only on the step you were given. If you see something worth doing later, list it under "Notes for next steps" in your final message — do not build it.
- Ask before adding any dependency not listed in this file.
- Never commit secrets. Every new env var goes into `.env.example` with a comment.
- End every step with: what you built, how to test it (exact commands), and any open issues.
- Keep commits small, one per logical change, message in English, imperative mood.

## What we are building now: Module 1 — Blog

The blogs of the three sites (VIP Visa, VIP Destinations, GO Experience) are written and published
from the studio. n8n workflows write drafts; the team edits them (text, SEO, images, FR / EN) or
writes its own posts, saved as drafts or published. Module 2 (flipbooks, below) is done.

```
n8n ──draft──┐
             ▼
studio ──create / edit / publish──▶ blog_posts (vipvisa's Neon database)
                                      │ each site reads its own published rows
         vipvisa.tn · www.vipdestinations.fr · goexperience.travel
```

### Roadmap (do not jump ahead)

| Step | Repo | Content |
| --- | --- | --- |
| B1 | Go-Deeper | `blog_posts` becomes shared: migration + `pnpm blog:migrate`, blog types in `packages/shared` |
| ‖ | Nadhir | Neon backup branch, `BLOG_DATABASE_URL` in the office `.env`, run the migration |
| B2 | vipvisa | Show only `site = 'vipvisa' AND status = 'published'`; render `html` content; its API fills the new columns. Online before any draft reaches the table |
| B3 | Go-Deeper | Studio › Blog: list of posts, filters by site, status and source |
| B4 | Go-Deeper | Editor (Tiptap): FR / EN tabs, SEO fields (title, description, slug, labels), save as draft |
| B5a | vipvisa | `/api/r2` serves `blog/<uuid>.webp` from the private `vipvisa` bucket; cover image on cards, post pages and link previews |
| ‖ | Nadhir | R2 read token on `vipvisa` + its keys in vipvisa's Vercel; the studio's token also writes `vipvisa` |
| B5b | Go-Deeper | Images in the editor (upload, WebP ≤ 1600 px, 10 MB max) and the cover image, into the post's site bucket |
| B6 | Go-Deeper + n8n | AI translation FR ↔ EN through an n8n workflow (Nadhir builds it: docs/blog-translation-n8n.md) |
| B7 | Go-Deeper | Publish / unpublish / delete, preview |
| B8 | n8n | The VIP VISA workflow writes a draft to `blog_posts` instead of calling vipvisa's API; its keys move to n8n credentials |
| D1–D4 | Go-Deeper | Studio editor redesign, before B9: one "Traduire" button, layout blocks, canvas with a hero cover, templates (section below) |
| B9 | goexperience | `/[locale]/blog` and `/[locale]/blog/[slug]` read the published `goexperience` posts |
| B10 | event.vip | `/blog` and `/blog/[slug]` read the published `vipdestinations` posts |
| B11 | vipvisa | Post pages in the studio's design (cover hero, layout blocks side by side) |
| SEO1 | vipvisa | Sitemap with every published post in both languages · breadcrumb markup |
| SEO2 | goexperience | Same as SEO1 |
| SEO3 | event.vip | Same as SEO1 · `robots.txt` |
| Later | | Scheduled publishing · AI images · n8n workflows for VIP Destinations and GO Experience · Article markup · drop the transitional column defaults (after B2 and B8) |

Decisions taken for Module 1:
- **One shared table:** vipvisa's existing Neon table `blog_posts`, extended: columns are added,
  none is removed or renamed, so vipvisa keeps working until B2. Each site reads only its own
  published rows. The studio's own PostgreSQL (the flipbook library) is unrelated.
- **One row per language:** a post has one row per locale (`fr`, `en`); its versions share
  `group_id`. A slug is unique per site and language.
- **Content:** `content_format` is `text` (paragraphs separated by blank lines, as n8n writes today)
  or `html` (the studio's editor).
- **Editor:** Tiptap, a Word-like editor (dependency approved, added in B4).
- **Author:** every row the studio writes (new or edited) gets the author "VIP Group".
- **Users:** the agency's team, not developers. No technical fields or words in the UI (slug, HTML,
  ids, status codes): the studio decides those itself.
- **Slugs:** made by the studio from the title, never shown or typed: lowercase without accents,
  110 characters at most, "article" when the title has no letter or digit, then "-2", "-3"… when
  another post of the same site and language uses it. A draft's slug follows its title on every
  save; a published version's slug never changes (B7), so shared links keep working.
- **Where it runs:** nothing goes to the office PC during Module 1: Nadhir runs the studio on his own
  PC, and the office gets the new version once everything works.
- **Look:** the blog pages' design is not approved yet; it is redone with Nadhir once the structure
  and logic are finished. Until then keep the UI plain and functional.
- **Images (B5, "option B"):** no public bucket and no DNS change (vipvisa.tn's name servers stay
  where they are). Each post's images go to the private bucket of its own site, under `blog/`:
  `vipvisa`, `goexperience`, `vipdestinations`, as `blog/<uuid>.webp`. Posts refer to them with the
  relative address `/api/r2/blog/<uuid>.webp` (in the HTML and in `cover_image`): each site
  serves it from its own bucket through its own `/api/r2` route, as for the flipbooks, so content
  never names a domain. vipdestinations' route already serves any image key; goexperience's needs
  `blog/` added (B9). The studio uploads WebP, at most 1600 px wide, from files of 10 MB at most.
- **Connection:** the studio reaches Neon with `pg` (already used for the library) through
  `BLOG_DATABASE_URL`, separate from `DATABASE_URL` / `PG*`, which mean the library.
- **Migrations:** numbered, recorded in `blog_schema_migrations`, run by hand with
  `pnpm blog:migrate` (a dry run; `--apply` changes the database). Never at start-up: the table is
  live on vipvisa.tn.
- Done in B1: `packages/shared/src/blog.ts` (`BLOG_SITES`, `BLOG_SITE_NAMES`, `BLOG_LOCALES`,
  `BLOG_STATUSES`, `BLOG_SOURCES`, `BLOG_CONTENT_FORMATS`, `isBlog*`, `BlogPost` = one row).
  `apps/studio/lib/blog/schema.ts`, migration 1: creates vipvisa's table if missing; drops the keys
  on `slug` alone and stops (rollback) on any other key; adds `id` (primary key), `group_id`,
  `site`, `locale`, `status`, `source`, `content_format`, `cover_image`, `updated_at`,
  `published_at`; `created_at` becomes NOT NULL; existing rows become vipvisa / en / published /
  n8n / text with `updated_at = published_at = created_at`; UNIQUE (site, locale, slug) and
  (group_id, locale); CHECKs matching the shared lists; index (site, status, date DESC);
  `lock_timeout` 10 s. Also `blogMigrationPlan`, `migrateBlog` (advisory lock 4101976),
  `blogPostCounts`. `scripts/blog-migrate.mjs` runs that file with Node's type stripping, so it
  keeps no runtime imports and no enums. Tests in `test/blog-schema.test.ts` replay vipvisa's exact
  INSERT and SELECT before and after. Transitional defaults (`site 'vipvisa'`, `locale 'en'`,
  `status 'published'`, `source 'n8n'`) keep vipvisa's API working; rows it adds before B2 have
  `published_at` NULL (B2 fills them).
- **Languages on the sites (B2, option A):** a page in one language lists that language's posts
  plus the other language's posts that have no version in it yet (shown as they are, with
  `lang` set). The other version's slug redirects (307) to this language's version.
- **HTML safety:** the sites render `html` content as it is. The studio must clean it when it saves
  (B4); vipvisa's API only writes `text`.
- Done in B2 (vipvisa, branch `claude/compassionate-maxwell-gt1po0`): `src/lib/blog.ts` reads only
  `site = 'vipvisa' AND status = 'published'`: `getBlogPosts(locale)` (list page and the three
  sitemaps), `findBlogPost(slug, locale)` (this language's row first, else the other's; redirect
  when the post has a version in this language; `versions` give the hreflang links),
  `getAllBlogSlugs`, `isBlogSlugTaken` (drafts included). The API writes every column (vipvisa /
  en / published / n8n / text, `published_at = now()`) and answers 409 on a unique violation
  (23505). `blog-article.tsx` renders `html` through `dangerouslySetInnerHTML` with Tailwind
  arbitrary-variant styles; title and article carry the post's `lang`. Migration 2 (here):
  `published_at = created_at` for published rows without one, run once B2 is online. Tested on a
  local copy of the table through vipvisa's own Neon driver (its `fetch` answered by a local
  PostgreSQL): lists in both languages, fallbacks, redirects, hreflang, 404 for drafts and other
  sites, sitemap, API (201, 409, other site's slug allowed). Already true before B2: vipvisa's
  `pnpm lint` fails (`next lint` is gone in Next 16, ESLint not installed), its build needs
  `DATABASE_URL` (`generateStaticParams`), and `app/sitemap.ts` lists English addresses only.
- Done in B3: `/blogs` (`app/blogs/page.tsx`, `force-dynamic`), reached from the home card.
  `lib/blog/db.ts` (`getBlogPool`: pg pool from `BLOG_DATABASE_URL`, max 3, on globalThis; null when
  unset), `lib/blog/filter.ts` (`parseBlogFilter`, `blogListHref`: filters and page in the address,
  a filter change goes back to page 1; French labels), `lib/blog/posts.ts` (`listBlogPosts`: one
  line per `group_id`, versions French first; title = French version's when there is one;
  `source` = first version's; status filter = any version has it; newest `updated_at` first; 50
  per page, total counted apart). Components in `components/blog/` (filters as links with
  `aria-current`, list with a coloured dot per version, pager hidden on one page and past the
  last). States: no `BLOG_DATABASE_URL`, read error, no post, no post for these filters, page
  past the end. Tests: `blog-filter`, `blog-list-ui` (jsdom), `blog-posts` (PostgreSQL).
- Done in B4: `/blogs/new` (`?site=` preselects) and `/blogs/[groupId]`; list titles link there and
  "Nouvel article" sits by the count. `lib/blog/draft.ts` (`BLOG_AUTHOR`, draft types,
  `checkBlogDraft`: shape and fields from the browser, French messages; a draft needs a title; date
  a real day; no slug comes from the browser), `lib/blog/html.ts` (`cleanBlogHtml` with sanitize-html: the
  editor's tags only, `http(s)`/`mailto`/`tel` links, `rel="noopener noreferrer"` on new-tab
  links, h1→h2, h4–h6→h3, trailing empty paragraphs dropped; `textToHtml` for n8n's text;
  `readTime` 200 words a minute, "min de lecture" / "min read"), `lib/blog/editor.ts`
  (`getBlogPostGroup`; `saveBlogPostDraft`: one transaction, `FOR UPDATE`, a post keeps its site,
  published versions refused (from B7: their changes go to `pending`), `updated_at` must match what the editor loaded, `freeSlug` makes each
  slug from the title (numbered when taken), then UPDATE / INSERT drafts by VIP Group with
  `content_format = 'html'`; a save that loses a race on a unique key is tried again, 3 tries in
  all; returns each version's id and `updated_at` so the editor saves again without reloading). `app/blogs/actions.ts` (`saveBlogDraftAction` checks again). Components:
  `blog-editor.tsx` (tabs, no slug field, `beforeunload` when unsaved, new post
  takes its address with `history.replaceState`), `rich-text-editor.tsx` (StarterKit with h2/h3
  and links; toolbar buttons do not take focus on mouse down; names "Titre de section" /
  "Sous-titre de section" so they never clash with the "Titre" field), `.blog-editor-content`
  styles in `globals.css`. Tests: `blog-html`, `blog-draft`, `blog-editor-ui` (jsdom, Tiptap
  replaced by a textarea), `blog-editor-db` (PostgreSQL); also driven in Chromium against a local
  copy of the table (create, format, save twice, reload, add FR to an n8n post, same title twice
  on a site → "-2", no error shown).
- Done in B5a (vipvisa): `src/lib/r2.ts` (goexperience's SigV4 presigner, bucket `R2_BUCKET`
  default `vipvisa`), `src/lib/blog-images.ts` (`isBlogImageKey`: `blog/<lowercase uuid>.webp`
  only; headers: `image/webp`, a year `immutable` in browsers, `Vercel-CDN-Cache-Control` one day;
  `absoluteImageUrl` for link previews), `src/app/api/r2/[...key]/route.ts` (404 for any other key
  without asking R2; 500 when the keys are missing; 502 when R2 refuses; 3 tries on R2 5xx).
  `coverImage` read from `cover_image`: shown on the card (16:9, decorative `alt=""`), at the top
  of the post, in `og:image` / `twitter:image` (`summary_large_image`) and the Article JSON-LD.
  vitest 5.1.0 added (dev, `pnpm test`), installed with pnpm's `minimum-release-age` of 14 days
  (vite 8.3.8, not the release of the day). vipvisa deploys with pnpm: its `package-lock.json` is
  stale (already missing `@neondatabase/serverless`). Tested locally: vipvisa built and run on a
  local copy of the table with a stand-in R2 (presigned GETs answered from memory).
- Done in B5b: the studio's token writes the three buckets (`R2_BUCKET_VIPVISA`, default `vipvisa`,
  added). `lib/blog/images.ts` (no server code: limits, accepted types, `checkImageFile`, the two
  addresses and their conversion: `toStudioImages` / `toSiteImages`, `coverToStudio` /
  `coverToSite`, `hasStudioImage`), `lib/blog/image-upload.ts` (`blogImageBucket`,
  `convertBlogImage`: sharp, `rotate()`, 1600 px max without enlarging, WebP quality 82, no
  metadata; `uploadBlogImage` → `blog/<uuid>.webp`; `readBlogImage`), `R2Client.getBytes`.
  Routes: `POST /api/blog-images` (route handler, not a Server Action: their 1 MB body limit) and
  `GET /blog-media/<site>/<uuid>.webp` (the studio's preview, `private` cache). Saving converts the
  studio's addresses into the site's for that post's own site only; `cleanBlogHtml` keeps an
  `<img>` only with a `/api/r2/blog/<uuid>.webp` src (and `alt`). `coverImage` in the draft: sent
  → saved on every version sent (null removes); left out → each version keeps its own. Editor: a
  cover picker; the toolbar's "Image" (asks for a description) and image files dropped or pasted
  are uploaded; images pasted as HTML from other sites are removed (`transformPastedHTML`); a new
  post's site is locked once it has an image. Tests: `blog-images` (real sharp, fake R2),
  `blog-html`, `blog-editor-db`, `blog-editor-ui`, `r2-client`; driven in Chromium against a
  stand-in R2 shared by the studio and a local vipvisa: cover 3000 px JPEG → 1600 px WebP, toolbar
  image with its description, a dropped file, save, reload, then the post on vipvisa (cover on the
  card and the page, images in the text, `og:image`), all through each side's own route.
- **Translation (B6):** done by Nadhir's n8n workflow (decision: n8n, not an AI SDK in the studio),
  which translates **one text at a time**: `POST BLOG_TRANSLATE_URL` with `{ text, from, to }` and
  the header `X-Studio-Key: BLOG_TRANSLATE_KEY` (the Header Auth credential's Name and Value), answering
  `{ language, output }` (also wrapped as `{ output: {…} }` or a one-item list). The studio sends
  title, description, labels ("a, b, c") and content in parallel calls. Contract and the
  recommended prompt rules in `docs/blog-translation-n8n.md`. Images never reach the AI.
- Done in B6: `lib/blog/translate.ts` (`protectImages` → `<img data-image="N" alt>` markers,
  `restoreImages` (unknown or repeated markers and other images dropped, lost ones counted),
  `readTranslation` (the four answer shapes; language names en/fr/english/french/anglais/français;
  a leading "Detected language: …" line dropped), `translateText` (one call, 120 s timeout, French
  messages for 401/403, 404, other errors, network, timeout, incomplete answers),
  `translateBlogVersion` (empty fields not sent; labels split back on commas; `unsure` lists the
  fields whose `language` is not the one asked), `translateConfigFromEnv`, `readTranslateInput`),
  `translateBlogVersionAction` in `app/blogs/actions.ts`. Editor (until D1): in a missing version's tab
  "Traduire depuis la version …" (primary) beside "Ajouter la version …"; in an existing version
  "Retraduire depuis la version …" after `confirm()`; offered only when set up and when the other
  version has a title (from B7 also into an online version); the result fills the version (date from
  the source when new), bumps `revision` so Tiptap starts afresh, and is not saved; status
  "Traduction en cours…" (save off meanwhile), then "Traduction prête : relisez-la, puis
  enregistrez." or "Traduction prête. À vérifier : …" (fields in another language, lost images).
  Tests: `blog-translate`, `blog-editor-ui`; driven in Chromium against stand-ins of the workflow
  (header checked, one call per field, markers only, images back with translated alt, draft
  saved). Checked against the real workflow's definition and its 10:24 run (n8n MCP): body.text in,
  `{ output: { language, output } }` out of the agent, `{ language, output }` sent back.
- Done in B7 (decisions: 1b, changes to an online version stay hidden until "Publier" again;
  2a, preview inside the studio; a post is deleted with its images; publishing needs title,
  description and text; "Supprimer l’article" only when nothing is online; "Supprimer cette
  version" for a draft version). Migration 3: `pending jsonb` (`BlogPendingChanges` in
  `packages/shared`: title, description, labels, content, date, readTime, coverImage), never read
  by the sites. `saveBlogPostDraft` writes an online version's changes to `pending` (null when they
  equal what is online, title and description compared trimmed) and returns `pending` per version;
  a draft keeps its slug once `published_at` is set. `lib/blog/publish.ts` (one transaction each,
  rows `FOR UPDATE`, `updated_at` checked): `publishBlogVersions` (draft → published,
  `published_at = now()`; online + pending → pending applied; `publishProblems` refuses all if a
  version lacks title, description or text), `unpublishBlogVersion` (→ draft, pending applied),
  `discardBlogChanges`, `deleteBlogVersion` (drafts only), `deleteBlogPost` (refused while online);
  deletions remove the rows first, then the images no other row uses (`removeBlogImages`, R2
  errors only logged). `lib/blog/editor-view.ts` (`EditorPost` / `EditorVersion` with
  `hasPending`, `shownVersion` = pending or row, `toEditorPost`, `BlogEditorResult`,
  `BlogEditorActions`). Actions in `app/blogs/actions.ts` (passed as `blogEditorActions`):
  `publishBlogPostAction` (with unsaved changes: check, `draftPublishProblems`, save, publish;
  else the loaded refs), unpublish, discard, delete version, delete post; each answers with the
  post as it now is (null once deleted). Editor: "Enregistrer" (secondary), "Publier…" (window
  with a checkbox per version; online without changes ticked and disabled; the open tab ticked),
  "Aperçu" (`/blogs/<id>/apercu/<locale>`, new tab, off while unsaved), banner on an online
  version ("En ligne sur …", "Annuler les modifications", "Dépublier"), tabs "En ligne · modifié",
  "Supprimer cette version" / "Supprimer l’article" (disabled with a note while online); every
  action confirmed in a `Modal`; a reload from the server bumps `generation` (fields remount);
  `leave` goes to `/blogs` after a delete. List: "· modifié" on versions with `pending`. Tests:
  `blog-publish`, `blog-actions` (PostgreSQL), `blog-publish-ui` (jsdom, `showModal` stubbed),
  `blog-editor-ui`, `blog-editor-db`, `blog-posts`, `blog-list-ui`; driven in Chromium against a
  local copy of the table and a stand-in R2 (refused without description, publish a new post,
  edit online + save, preview, list badge, discard, edit + publish, slug kept, delete a version,
  unpublish, delete the post and its cover).
- Done in B8 (decisions: n8n's AI assistant applies the change from a prompt; the studio's Neon
  connection; English + French drafts; no email; vipvisa's API no longer called): the workflow
  "VIP VISA – Daily AI Blog Post (7 PM)" keeps news → AI post → "Validate Blog Post Format", then
  "Prepare translation" (4 texts; the article as `<p>`), "Translate to French" (the translation
  workflow, `X-Studio-Key`, one call per text, On Error: Continue), "Build drafts" (studio's slug
  base, reading time and limits; French left out when title or text is missing, empty or English),
  "Save drafts to Neon" (Postgres credential "VIP VISA Blog (Neon)", one INSERT … SELECT: one
  `group_id`, `draft` rows, vipvisa / n8n / text, author "VIP VISA Editorial", first free slug
  `base`, `base-2`…). NewsAPI's key moves to the `NewsAPI` Header Auth credential; the POST to
  vipvisa's API, its result nodes and the Gmail step are removed. Sources and the paste-ready
  prompt in `docs/n8n/vipvisa-blog-drafts/` (`prompt.txt` must hold the three files unchanged),
  guide in `docs/blog-n8n-drafts.md`. Tests: `n8n-blog-drafts` (the Code nodes with a stand-in for
  n8n's `$` / `$input` / `itemMatching`, the SQL on PostgreSQL, then the studio's list, editor and
  save on the result).
- Done in B9 (goexperience, branch `claude/compassionate-maxwell-gt1po0`; decisions: the studio's
  design, `@neondatabase/serverless` 1.0.2 as vipvisa, « Blog » in the header menu, languages as
  vipvisa (option A)): `src/lib/blog-post.ts` (no imports: types, `rowToPost`, `textToHtml`,
  `postHtml` (photos `loading="lazy"`), `postDate` / `postMeta` "3 déc. 2026 · 4 min de lecture" in
  the post's language, `blogPostLookup`, `absoluteImageUrl`), `src/lib/blog.ts` (`BLOG_DATABASE_URL`,
  none → no post and a warning; `site = 'goexperience' AND status = 'published'` only;
  `getBlogPosts(locale)`, `findBlogPost(slug, locale)` as vipvisa; date as `to_char`; each read in
  `unstable_cache` 60 s (tag `blog`) and React `cache()`). `r2-objects.ts`: `blog/<lowercase
  uuid>.webp` → `blog-image`, `blogImageHeaders` (WebP, a year `immutable`, Vercel CDN one day).
  Pages (`force-dynamic`, so the build never reaches Neon): `/[locale]/blog` (dark band, cards with
  cover 16:10, labels, title, description, date · reading time; a post of the other language has
  `lang` and "En anglais" / "In French") and `/[locale]/blog/[slug]` (`BlogArticle`: the cover as a
  hero, `min-h max(78svh, 560px)`, darkened top and bottom, « Tous les articles », labels, serif
  title, date · reading time; without cover the dark band; "Cet article n'existe qu'en …" when
  shown in the other language; the description as the lead; `.blog-content` in `globals.css`: a
  44rem column, blocks 68rem, two columns from a 40rem container, text first below it, empty
  photo places hidden). Metadata: canonical = the post's own language's address, hreflang per
  published version, x-default French, `og:image` / `summary_large_image` from the cover; no
  JSON-LD nor sitemap yet (Later). Redirect 307 to this language's version; 404 for drafts, other
  sites and unknown slugs. Header: « Blog » link (desktop and phone menu, `aria-current="page"`).
  Texts in `messages` (`blog`, `meta.blog`, `nav.blog`). Tests: `blog-post.test.ts`,
  `r2-objects.test.ts`; driven in Chromium: a « Récit de voyage » written and published in the
  studio (cover and 4 block photos to a stand-in R2), then the site on a local copy of the table
  through the Neon driver (lists in both languages, badges, redirects, 404s, hero, blocks side by
  side and stacked on a phone, metadata, menu link, a `text` post). Already true before B9:
  goexperience's `pnpm lint` fails (no ESLint config).
- Done in B10 (event.vip, branch `claude/compassionate-maxwell-gt1po0`; decisions: the studio's
  design in VIP Destinations' navy, gold and Inter, `@neondatabase/serverless` 1.0.2, each address
  keeps its own language): the site's language is the `NEXT_LOCALE` cookie and its addresses have
  none, so a redirect by cookie would hide the English versions from search engines (no cookie =
  French). `src/lib/blog-post.ts` (as goexperience's, without `blogPostLookup`: `toBlogPostPage`,
  `otherLocale`, `blogVersionLink(page, visitor)` → `other` (post in the visitor's language, link to
  the other version), `also` (post in the other language, the visitor's exists), `only`, or null;
  `blogAlternates` (hreflang per version, x-default French, none for a single address)),
  `src/lib/blog.ts` (`site = 'vipdestinations' AND status = 'published'`; list as vipvisa's
  option A for the cookie's language; a slug shows its own row, the cookie's language first only
  when both versions share the slug; `unstable_cache` 60 s, tag `blog`, React `cache()`).
  `r2-objects.ts`: `blog/<lowercase uuid>.webp` → `blog-image` (`blogImageHeaders`: WebP, a year
  `immutable`, Vercel CDN one day); other images under `blog/` stay photos. Pages
  (`force-dynamic`): `/blog` replaces the placeholder (eyebrow, title, gold bar, intro, cards 16:10
  with an "En anglais" / "In French" badge) and `/blog/[slug]` (`components/blog/BlogArticle`: hero
  `min-h max(70svh, 520px)` below the solid header, labels, bold title, gold bar, date · reading
  time; "Read in English" / "Lire en français" (`lang`, `hreflang`) beside « Tous les articles »;
  in the other language a note "Cet article existe aussi en … : Le lire en …" or "n'existe qu'en
  …"; `.blog-content` in `globals.css`: links navy with a gold underline, quotes in Cormorant).
  Metadata: "<title> | VIP EVENTS", canonical = the address, `og:locale` the post's,
  `og:image` / `summary_large_image` from the cover. Header and search already linked `/blog`.
  Tests: `blog-post.test.ts`, `r2-objects.test.ts`; driven in Chromium: an « Événement » written
  and published in the studio (cover and 3 block photos to a stand-in R2's `vipdestinations`
  bucket), then the site on a local copy of the table through the Neon driver (both cookies, note
  link, switcher, English only, text post, shared slug, drafts and other sites 404, phone).
  Already true before B10: event.vip's `pnpm lint` fails (ESLint not installed, no config).
- Done in B11 (vipvisa, branch `claude/compassionate-maxwell-gt1po0`; asked on 2026-12-09 with the
  SEO steps, one site per step): the post page takes the studio's design in VIP VISA's black,
  orange and Montserrat. `src/lib/blog-view.ts` (no runtime imports: `textToHtml`, `postHtml` (photos
  `loading="lazy"`), `postDate` / `postMeta` "3 déc. 2026 · 4 min de lecture" in the post's
  language). `blog-article.tsx` is now a server component: the cover as a hero (`min-h
  max(78svh, 560px)`, darkened top and bottom, under the transparent navbar), else the dark band
  `#0a0c10`; « Tous les articles » / "All articles", labels, bold title, orange bar, date · reading
  time; "Cet article n’existe qu’en …" when shown in the other language; the description as the
  lead; `.blog-content` in `globals.css` (`@layer components`: links black with an orange
  underline, orange list markers and quote border, blocks as goexperience's). The author card and
  the "Back to All Articles" button are gone. Texts in `messages` (`blog`). List page, cards,
  metadata and JSON-LD unchanged. Tests: `blog-view.test.ts`; driven in Chromium: a « Guide visa »
  written and published in the studio (cover, the template's "Image + texte" photo and a "Deux
  photos" block from the menu, to a stand-in R2's `vipvisa` bucket), then the site on a local copy
  of the table through the Neon driver (hero, blocks side by side and stacked text first on a
  phone, no sideways scroll, the note on `/en`, an n8n text post without cover, redirects and
  hreflang between versions, 404 for drafts and unknown slugs). Found for SEO1: vipvisa's English
  addresses are `/en/…` (`localePrefix` "always": `/blog/…` answers 307), yet its canonical for an
  English post is `https://vipvisa.tn//blog/<slug>` and its hreflang / sitemap use `/blog/…`.
- Done in SEO1 (vipvisa; decisions: keep the `/en/` addresses, fix every page, breadcrumb markup
  only, nothing shown to visitors): `src/lib/seo.ts` (type imports only: `SITE_URL` from
  `NEXT_PUBLIC_BASE_URL`, default `https://vipvisa.tn`; `localeUrl` (`/en`, `/fr/contact`…),
  `blogPostUrl`, `pageAlternates` (canonical, en / fr, x-default English), `postAlternates`
  (canonical = the post's own language's page, also when `/en` shows a French-only post;
  language links only when both versions are published), `crumbNames` (Home / Accueil, Blog,
  Contact us / Contactez-nous), `breadcrumbList`, `SITEMAP_PAGES`, `sitemapEntries`). Pages: home,
  contact, chat (its own `generateMetadata`: it inherited the home page's canonical), blog list
  and posts take their canonical, language links and `og:url` from it; the `[locale]` layout no
  longer sets any. Breadcrumb JSON-LD in the page's language on home, contact, blog list and posts
  (Accueil › Blog › title); the blog list's `Blog` JSON-LD and the Article's `mainEntityOfPage`
  use each post's canonical; the API's answer names `/en/blog/<slug>`. `app/sitemap.ts`
  (`revalidate` 3600): the 4 pages in both languages with their language links, then every
  published row once at its own address (`getSitemapPosts` in `lib/blog.ts`: `updated_at` in UTC,
  the versions' slugs) with the other version's link; the blog list dated by its newest post;
  without the database, the pages only (logged). `NEXT_PUBLIC_SITE_URL` is no longer read; the
  unused `lib/sitemap.ts` and `lib/sitemap-data.ts` are removed. `robots.ts` unchanged. Tests:
  `seo.test.ts`; checked on a local build against a local copy of the table: 24 sitemap entries
  (8 pages, 16 posts), every address and language link in it answering 200 without a redirect,
  each page's canonical, hreflang, `og:url` and breadcrumb in both languages.
- Done in SEO2 (goexperience; decisions: blog only, for the sitemap and the breadcrumbs; its
  addresses were already right: canonical and language links on every page, `/fr` / `/en`,
  x-default French): `src/lib/blog-seo.ts` (type imports only, the origin passed in: `blogUrl`,
  `blogPostUrl`, `postLanguages` (each published version, x-default French else English; the post
  page's language links come from it too), `breadcrumbList`, `SitemapPost`, `blogSitemapEntries`:
  the blog in both languages dated by its newest post, then every published row once at its own
  address with its versions' links). `getSitemapPosts` in `lib/blog.ts` (`updated_at` in UTC,
  `unstable_cache` 60 s, tag `blog`). `app/sitemap.ts` is `force-dynamic` (the build never reaches
  Neon); a failed read is logged and the pages stay listed. Breadcrumb JSON-LD in the page's
  language: Accueil › Blog on the list, Accueil › Blog › title on a post (the page's own address
  last, also when it shows the other language's post). Home and journeys unchanged (still dated at
  each request); flipbooks not in the sitemap. Tests: `blog-seo.test.ts`; checked on a local build
  against a local copy of the table: 16 sitemap entries (10 pages, 2 blog lists, 4 posts; the draft
  left out), every address and language link answering 200 without a redirect, each blog page's
  canonical, hreflang, `og:url` and breadcrumb in both languages, 307 and 404 as before.
- Done in SEO3 (event.vip; decisions: fix home and contact's addresses; sitemap = home, contact,
  blog and posts, brochures left out; breadcrumbs on the blog only; robots.txt keeps crawlers out
  of `/api/` but `/api/r2/`): `src/lib/seo.ts` (imports only the pure `blog-post.ts` and `site.ts`:
  `pageUrl` (`pageUrl("/")` = `https://www.vipdestinations.fr/`), `HOME_URL`, `CONTACT_URL`,
  `BLOG_URL`, `blogPostUrl`, `crumbNames` (Accueil / Home, Blog), `breadcrumbList`,
  `blogBreadcrumb(locale)`, `postBreadcrumb(post)` (the post's own language, the language of its
  address), `SitemapPost`, `sitemapEntries`: home, contact, the blog dated by its newest post, then
  each post address once with `blogAlternates`' links; a slug both rows share is listed once,
  dated by the newer, with the French row's links, what a crawler without cookie reads there).
  `src/lib/site-metadata.ts` (`siteOpenGraph`: the layout's share card without an address; home
  and contact spread it and add their `url`, as a page's `openGraph` replaces its layout's). The
  layout's `og:url` `https://vip-events.com` (V3, left as is) is gone; home and contact have their
  canonical. `getSitemapPosts` in `lib/blog.ts` (`updated_at` in UTC, `unstable_cache` 60 s, tag
  `blog`). `app/sitemap.ts` (`force-dynamic`; a failed read is logged, the pages stay listed).
  `app/robots.ts`: `Allow: /`, `Allow: /api/r2/`, `Disallow: /api/` (the longest rule wins; X's
  link-preview bot obeys robots.txt and needs the covers), `Sitemap:`. Pages have no language links
  (one address for both languages). Tests: `seo.test.ts`; checked on a local build against a local
  copy of the table, without cookie and with `NEXT_LOCALE=en`: 8 sitemap entries (3 pages, 5 post
  addresses; the shared slug once, the draft left out), every address and language link answering
  200 without a redirect, each page's canonical, hreflang, `og:url` and breadcrumb, no page naming
  vip-events.com, 404 for drafts and unknown slugs.

### Studio blog editor redesign (D1–D4, before B9)

Asked by Nadhir on 2026-12-07: more modern posts (text and photos side by side), the cover as the
post's header, one translation button, a Canva-like way of building a post. **Studio only:** the
editor and its preview (`/blogs/<id>/apercu/<locale>`) show the new design; no site changes until
Nadhir approves it, then vipvisa, B9 and B10 take it over (until then a site shows new blocks one
under the other). Approved for B9 on 2026-12-09: goexperience and vipdestinations (B10) show it;
vipvisa too since B11 (asked by Nadhir on 2026-12-09).

| Step | Content |
| --- | --- |
| D1 | One "Traduire" button for the post |
| D2 | Layout blocks "Image + texte" (photo left or right) and "Deux photos": cleaned, translated, previewed |
| D3 | Canvas: the cover as a hero (title over the photo) in the editor and the preview, "+" block menu, block toolbar, blocks moved (drag or ↑↓), settings panel, computer / phone switch |
| D4 | Starting templates: "Guide visa", "Récit de voyage", "Événement", blank page |

Decisions:
- **Translation:** one "Traduire" button beside the language tabs. It translates the open version
  into the other language; when the open one has no title, the other one into it; off until a
  version has a title. Replacing a version that holds something asks first (the studio's window).
  The result is saved at once: a draft stays a draft, an online version gets it as `pending`.
- **Blocks (D2):** "Image + texte" (the photo beside the text, left or right; on a phone the text
  first, then the photo) and "Deux photos" (side by side with captions, one under the other on a
  phone). Not now: full-width photo, quote, "Bon à savoir" box.
- **Cover (D3):** a hero at the top of the post: the photo across the page, darkened towards the
  bottom, with the labels, title, date and reading time on it; the description under it as the
  lead paragraph.
- **Editor (D3–D4):** a canvas that looks like the post, a "+" menu with block thumbnails, a
  settings panel (site, date, Google description, labels), a computer / phone switch, templates.
- Done in D1: `components/blog/translate-button.tsx` (`translationDirection(titles, onScreen)`;
  `TranslateButton`: "Traduire" + "FR → EN", its accessible name says the whole direction
  ("Traduire la version française en anglais"), "Traduction…" while it runs, a note when no
  version has a title). `blog-editor.tsx`: `startTranslation` (asks with `Modal` when the target
  `hasText`), `translateVersion` (builds on `latest`, the versions as last rendered, so what is
  typed meanwhile is kept; opens the translated tab; saves through `saveVersions(next,
  noticeFor)`), notices "Traduction enregistrée en brouillon : relisez-la." / "Traduction
  enregistrée : le site l’affichera après « Publier… »." (+ " À vérifier : …"). Removed: the
  "n’existe pas encore en …" banner, "Traduire / Retraduire depuis la version …",
  `window.confirm`, "Ajouter la version …". A missing version's tab reads "à créer" and offers
  "Écrire la version … vous-même"; the site select is off while busy. Tests: `blog-editor-ui`
  (both directions, confirmation, online target → `pending`, unsure fields, typing during a
  translation, failure, no title, not set up, by hand), `blog-publish-ui`. Fixed after D1: the
  editor shows the post page's breadcrumb and names the browser tab after the post's title (also
  once a new post is saved and takes its address without a reload); the pages show their own
  breadcrumb only when there is no editor (no database, read error, unknown post).
- Done in D2: `lib/blog/block-markup.ts` (the blocks' HTML, no imports: `<div data-block="image-text"
  data-side="left|right"><div>text</div><figure><img></figure></div>` and `<div
  data-block="photos">` with two `<figure>`, a `<figcaption>` when captioned; a photo not added yet
  is a `<figure>` without `<img>`; `blockAttributes`, `emptyPhotoSlots`), `lib/blog/blocks.ts`
  (Tiptap nodes, no React: `doc` = `(block | layout)+`, so blocks stay at the top level, never in a
  list, a quote or another block; `imageText` (text: paragraphs, titles, lists, quotes…; attributes
  side, src, alt), `photos` (atom; `photos`: two `{ src, alt, caption }`); `blogContentExtensions`;
  `newLayoutBlock`; `insertLayoutBlock`: in place of the empty paragraph holding the cursor, else
  after its top-level block, the cursor into the block's text (after "Deux photos": into the
  paragraph that follows, added if needed); `imagePosition`: an image never goes inside a block,
  after it), `components/blog/block-views.tsx` (React node views: a bar with the block's name,
  "Photo à gauche / à droite" (`aria-pressed`) and "Supprimer"; photo places to click or drop a
  file on, "Changer la photo", "Description" (the alt, asked like the toolbar's images), caption
  fields; uploads through `BlockUploadContext`; the controls carry `data-block-ui` and keep their
  events from ProseMirror (`stopEvent`)). Toolbar: "Image + texte", "Deux photos". Pasted HTML
  keeps this site's studio images (`keepPastedImages`), so a block or image cut and pasted keeps its
  photos. `cleanBlogHtml` keeps `div` (a known block's attributes only), `figure`, `figcaption`.
  Translation: block tags travel as `<div data-block="N">` markers (`protectBlocks` /
  `restoreBlocks`); `missingBlocks` → "N bloc(s) de mise en page n’ont pas suivi, refaites-les".
  `publishProblems`: a photo missing in a block refuses publishing ("Une photo manque dans un
  bloc : ajoutez-la, ou supprimez le bloc, avant de publier."). `globals.css`: `.blog-editor-content`
  is a container (`container-type: inline-size`), under 34rem a block's parts stack, text first;
  "Image + texte" keeps the photo's ratio, "Deux photos" crops to 4:5; the preview
  (`blog-content-preview`) shows a missing photo as "Photo à ajouter". Sites unchanged: until they
  take the design over, vipvisa shows a block's parts one under the other (Tailwind's preflight),
  photos at their own ratio. Tests: `blog-blocks` (HTML in and out, nesting, insertion),
  `blog-blocks-ui` (the real editor in jsdom: insert, upload, side, description, caption, delete,
  image after a block, read only), `blog-html`, `blog-translate`, `blog-publish`, `blog-images`;
  driven in Chromium against a local copy of the table, a stand-in R2 and a stand-in workflow
  (build a post, publish refused while a photo is missing, save, reload, preview at computer and
  phone widths, translate, publish; a file dropped on a place and into a block's text, Backspace in
  a caption, a block selected, cut and pasted).
- Done in D3 (choices made for Nadhir to confirm: the title is typed on the cover; the description
  is edited in "Réglages" as "Description Google" and shown as the lead; "+ Ajouter" replaces the
  toolbar's insert buttons; the handle follows the cursor's block; phone width 390 px; the preview
  has its own switch). `lib/blog/blocks.ts`: `BlockKind`, `newBlock`, `insertBlock` (was
  `insertLayoutBlock`), `currentTopBlock`, `canMoveBlock` / `moveBlock` (swaps a top-level block
  with its neighbour, the cursor or the selected block moving with it; the empty paragraph Tiptap
  keeps at the end is neither moved nor moved past), `BlockMoves` (Alt+Shift+↑/↓),
  `startBlockDrag` / `endBlockDrag` (the handle hands ProseMirror its own drag, `view.dragging`
  with the block's NodeSelection, so a drop moves the block). `lib/blog/post-meta.ts` (no runtime
  imports: `readTimeLabel`, also the server's `readTime`; `estimateReadTime`; `postDate` "3 déc.
  2026" / "3 Dec 2026" in UTC, "" for a day that does not exist; `labelList`; `heroMeta`).
  Components: `block-menu.tsx` (`BLOCK_CHOICES`: 9 blocks with SVG drawings, photo blocks only
  when uploads work; `role="menu"`, arrows on its 3 columns, Home / End, Escape back to its button,
  Tab or a click elsewhere closes), `post-hero.tsx` (`PostHero`, no hooks: the preview renders it
  on the server), `device-view.tsx` (`DeviceSwitch`, `DeviceFrame` with `data-device`,
  `DevicePreview`). `rich-text-editor.tsx`: `toolbarSlot` portals the toolbar into the editor's
  top bar; the gutter beside the cursor's block ("Ajouter un bloc ici", ⠿, "Monter le bloc",
  "Descendre le bloc"; "+" alone when the block cannot move), placed from `nodeDOM` on every
  transaction and resize, shown while the editor has the focus, without a slide (a drag pressed
  on a sliding handle never ended in headless Chromium). `blog-editor.tsx`: a sticky top bar (tabs,
  Traduire, Ordinateur / Téléphone, Aperçu, Enregistrer, Publier…, toolbar, status);
  `VersionCanvas` (`PostHero` with `TitleField`, a one-line textarea sized by `field-sizing:
  content` or by script; the cover's buttons on the photo, or "Ajouter une photo de couverture" in
  its place; a photo dropped on the header becomes the cover; the lead with "Modifier la
  description", which focuses the panel's field); "Réglages" (`aside`: site, then `VersionSettings`:
  date, "Description Google", labels; the delete buttons). The preview page shows the same hero and
  body in `DevicePreview`. `globals.css`: `.post-canvas` (a container), `.post-hero` (16:9, 4:5
  under 34rem, darkened towards the bottom), `.device-frame[data-device="phone"]`, `.block-gutter`
  (outside the phone at phone width), no outline on the focused text. Tests: `blog-blocks`,
  `blog-post-meta`, `blog-blocks-ui` (menu, keys, handle), `blog-editor-ui` (hero, lead, panel,
  switch), `blog-canvas-ui` (`PostHero`, `DevicePreview`); driven in Chromium against a local copy
  of the table and a stand-in R2 (cover dropped on the header, blocks from the menu, ↑,
  Alt+Shift+↓, drag, last block, phone width, save, reload, preview at both widths, 20 drags pressed
  right after a click, no browser error). Fixed in D3 (there since B4): the empty line Tiptap adds
  after a final block on the first click no longer counts as a change (`onUpdate` compares the
  content without its trailing empty paragraphs), so opening a post that ends with a list or a
  block and clicking in it no longer says "Modifications non enregistrées" nor turns "Aperçu" off.
- Done in D4 (decisions: a gallery on « Nouvel article »; titles, lists and photo blocks placed,
  with grey hints in the parts to write; each template on its own site, Guide visa → vipvisa,
  Récit de voyage → goexperience, Événement → vipdestinations; both versions, French and English).
  `lib/blog/hints.ts` (no imports: `HINT_ATTRIBUTE` = `data-hint`; `withoutHints` drops a hinted
  p / h2 / h3 left empty, a list item whose only paragraph is hinted and empty, then a list left
  without items, and the attribute from parts written in; a user's own empty parts stay).
  `lib/blog/templates.ts` (`BLOG_TEMPLATES`: id, name, summary, site, `versions.fr` / `.en` =
  `hints` (title, description, labels) + `content`, written as the editor's own HTML, no `<>&"`
  nor no-break space in the texts, so an untouched version reads back exactly as its template;
  `BLANK_TEMPLATE` = "vierge"; `findBlogTemplate`). `blocks.ts`: `TemplateHints` (global attribute
  `hint` on paragraphs and headings, `keepOnSplit: false`, so Enter and a new list item carry
  none; a plugin puts `.blog-hint` on an empty hinted textblock, which `globals.css` shows as a
  floated `::before { content: attr(data-hint) }`, the caret at its start). `translateBlogVersion`
  runs `withoutHints` first: hints are never sent to n8n (saving: see "Fixed after D4").
  `app/blogs/new/page.tsx`: without `?modele=`, `components/blog/template-gallery.tsx` (server
  component; cards with SVG drawings, `drawings.tsx` shared with the block menu; « Page blanche »
  keeps the list's `?site=`); `?modele=<id>` or `vierge` opens the editor with `template`.
  `blog-editor.tsx`: `FormVersion.template`; `untouched` (from a template, no id, no title,
  description nor labels, content as the template's) → `toSave` leaves such a version out of
  saves and of « Publier… » (all untouched: all sent, so saving says what is missing); the notice
  then adds "La version anglaise du modèle sera enregistrée dès que vous y écrirez, ou que vous la
  traduirez."; « Traduire » into an untouched version asks nothing; the cover's title, the lead,
  "Description Google" and labels show the hints as placeholders. Tests: `blog-templates`
  (`withoutHints`, each template through `cleanBlogHtml`), `blog-templates-ui` (each template read
  back exactly by the real editor, hints shown and hidden, Enter, new item, gallery),
  `blog-editor-ui`, `blog-translate`, `blog-editor-db`; driven in Chromium against a local copy of
  the table, a stand-in R2 and a stand-in workflow (gallery, each template and site, caret,
  typing, save FR only, reload, translate, « Publier… », site locked after a photo, « Page
  blanche »; no hint reached the workflow). Fixed later: a section left empty no longer keeps its
  title online (see "Photos on the studio's disk").
- Fixed after D4 (decisions: hints kept until Publier; the template in the post's address; photos
  deleted at confirmed actions). **Hints:** `cleanBlogHtml` keeps `data-hint` on p / h2 / h3, so a
  draft (and `pending`) is saved with its hints and empty parts, and they come back on reload;
  `onlineHtml` (html.ts: `withoutHints`, then trailing empty paragraphs) is what goes online:
  `publishBlogVersions` (draft → published) and an online version's pending changes applied;
  `pending` is null when `onlineHtml` of the changes equals what is online; the preview renders
  `onlineHtml`. **Template:** after the first save the address is `/blogs/<id>?modele=<id>`;
  `app/blogs/[groupId]/page.tsx` reads `?modele=` and `initialVersions` gives each missing
  version the template's content again (date from the other version), also after `reset`
  (Publier…). **Photos:** migration 4, `blog_unused_images` (group_id, image_id, site, noted_at;
  PRIMARY KEY (group_id, image_id)), never read by the sites. `lib/blog/unused-images.ts`
  (`rowImageIds` / `rowImages`, `unusedImages` (moved from publish.ts), `noteUnusedImages`: in the
  transaction of a save, publish, unpublish with pending or discard, notes the rows' images from
  before it, and the editor's `uploads`, that no row of the post uses now; `removeUnusedImages`:
  after a confirmed action, notes `uploads` too, deletes from R2 the noted images no post uses,
  forgets the notes of those still used, keeps a note when R2 refuses, never throws). A plain save
  deletes nothing (Ctrl+Z, paste). `images.ts`: `BlogImage`, `studioImageOf`, `readUploads` (500
  at most). The editor keeps the studio addresses it uploaded and has not reported yet
  (`unreported`), sends them with each save (`draft.uploads`) and each action (`uploads`), and
  forgets them once the server accepted. Actions: `withPost` runs `removeUnusedImages` when the
  action succeeded. Tests: `blog-templates` (hints kept, `onlineHtml`), `blog-editor-db`,
  `blog-publish` (online without hints, R2 failure kept), `blog-actions` (cover replaced online,
  photo replaced before the first save, discard, photo used by another post, uploads at unpublish,
  unreadable uploads), `blog-schema` (migration 4), `blog-editor-ui` (address, untouched version
  back after reload and Publier…, uploads reported), `blog-publish-ui`; driven in Chromium against
  a local copy of the table and a stand-in R2 (hints after save and reload, clean preview, a save
  deleting nothing, a replaced cover deleted at Publier, a pending cover at « Annuler les
  modifications », a cover replaced before the first save deleted at Publier, the English template
  kept after Publier). Known: a photo cut from one post and pasted into another is deleted at the
  first post's next confirmed action unless the second was saved first; photos orphaned before
  migration 4 stay in the buckets.
- Photos on the studio's disk, empty sections (decisions, after D4: photos stay on the studio
  until « Publier », then move to R2, the studio's copy deleted; unused ones older than 7 days
  swept; a template section nobody wrote in goes online without its title). `lib/blog/image-store.ts`
  (`LocalImageStore`, `localImageStore(dir)`: `<STORAGE_DIR>/blog-images/<site>/<uuid>.webp`,
  written aside then renamed; save / read / remove / list with the time saved; ids checked).
  `image-upload.ts`: `uploadBlogImage` keeps the WebP on the disk (no R2 keys needed);
  `readBlogImage` (the preview route): the disk's copy, else the bucket's (null without R2 keys);
  `removeBlogImages`: the disk's copy, then the bucket's; `onlineImages()` → `OnlineImages`
  (publish.ts): `send(site, ids)` PUTs the disk's copies, checks the others are in the bucket
  (LIST on the key), a French message when one cannot go (no keys, R2 error, found nowhere);
  `sent(site, ids)` deletes the disk's copies. `publishBlogVersions(pool, groupId, refs, images)`:
  after the checks, inside the transaction, sends the photos of what goes online (a draft's
  content and cover, or an online version's pending ones), refuses on a message (rolled back),
  and calls `sent` after the commit. `unused-images.ts`: `sweepLocalImages(pool, store, now)`
  deletes disk photos older than `LOCAL_IMAGE_MAX_AGE_MS` (7 days) that no row uses; run after
  « Publier » (actions) and at start-up (`instrumentation.ts`, in the background, when
  `BLOG_DATABASE_URL` is set). `hints.ts`: `withoutEmptySections` (top-level elements; from the
  end, a written h2 / h3 followed, up to the next title of its level or above, only by hints left
  empty, empty lines or dropped subsections goes with them; a hinted title written in, a photo
  block or any text keeps the section; a title with no hint after it stays); `onlineHtml` runs it
  first; `publishProblems` checks the text of `onlineHtml(content)`, so a template's titles alone
  are no text. Tests: `blog-images` (disk store, upload without R2 keys, preview order,
  `onlineImages`, removal), `blog-publish` (photos sent before the commit, refusal publishes
  nothing, only what goes online, sweep on a real folder, empty sections, titles alone),
  `blog-actions` (photos sent and settled, refusal keeps the draft, sweep after Publier),
  `blog-templates` (`withoutEmptySections`, each template online); driven in Chromium against a
  local copy of the table and a stand-in R2 with LIST (cover on the disk only until Publier, shown
  after save and reload, moved to R2 at Publier and shown from there, a pending cover moved and the
  old one deleted, an 8-day-old unused photo swept, "Guide visa" half written: preview and online
  keep only the written section and the photo block's section).

## Module 2 — Flipbooks (done)

A Heyzine-style tool: the team uploads a PDF, the app converts it into a page-flip book, and goexperience.travel shows it to visitors.

### Roadmap

| Step | Content |
| --- | --- |
| 1 | Monorepo scaffold, tooling, empty packages |
| 2 | `@vipgroup/converter`: PDF → WebP pages (3 sizes) + `manifest.json` + `search.json`, with a CLI |
| 3 | `@vipgroup/flipbook` reader core: flip + sound, double/single page, thumbnails, zoom, fullscreen, keyboard/swipe, lazy loading |
| 4 | Reader: PDF download + in-book search |
| 5 | Studio: home, folders, upload + progress, folder and flipbook pages |
| 6 | Link the studio to goexperience.travel: sub-steps S1–S9 below, in this order |
| 7 | A second site, VIP Destinations (www.vipdestinations.fr), and publishing per site: sub-steps V1–V7 below |
| Later | Branding per book · Interactive pages (links, hotspots, video, table of contents) · Sharing & protection (page links, embed code, password, stats; the share button is done in S4) |

Steps 1–5 are done. Step 6 runs website-first: goexperience learns to read books, it is tested on a
book uploaded by hand, and only then does the studio write to R2.

| Sub-step | Repo | Content |
| --- | --- | --- |
| S1 | Go-Deeper | Fixed 15 MB PDF limit everywhere (studio and CLI) · reader package file (`.tgz`, v0.1.0) |
| S2 | goexperience | `/api/r2` serves `flipbooks/<id>/…` (`.json`, `.webp`, `.pdf`), cache headers, PDF download name |
| S3 | goexperience | Install the `.tgz` · `src/lib/flipbooks.ts` reads `flipbooks/index.json` (slug → book) |
| S4 | goexperience | Book page `src/app/[locale]/flipbook/[id]/page.tsx` (short id): `<Flipbook />`, metadata, 404, "Partager" button · collection page `/flipbook` |
| ‖ | Nadhir | Cloudflare guide, in parallel with S2–S4: R2 write token, one test book uploaded with rclone, `index.json` by hand |
| S5 | test | S2–S4 on the test book (local, then a Vercel preview) |
| S6 | Go-Deeper | Studio R2 client (SigV4 PUT / DELETE) · upload one book folder |
| S7 | Go-Deeper | "Publier / Dépublier": upload or delete the book, update `flipbooks/index.json` |
| S8a | Go-Deeper | Docker Compose: the studio runs in a container on the office PC (replaces pm2), books in a volume |
| S8b | Go-Deeper | PostgreSQL as a second Compose service; it replaces `library.json` (behind `LibraryRepository`) |
| S9 | test | End to end, Vercel cache, a 15 MB PDF, phones |

Decisions taken for step 6:
- **PDF limit:** 15 MB, fixed (no env var, no CLI flag), checked by the studio upload and by the
  converter itself.
- **Package delivery:** no registry. `pnpm pack:flipbook` builds `vipgroup-flipbook-<version>.tgz`; it
  is committed in goexperience under `vendor/` and installed as `file:vendor/…`. The name stays
  `@vipgroup/flipbook`.
- **Bucket layout:** one folder per book id (`flipbooks/<id>/`) plus the published list
  `flipbooks/index.json` (contract below).
- **Draft / published:** a book is uploaded to R2 only when it is published; drafts stay on the office
  PC. Unpublishing deletes the book's files and removes it from `index.json`.
- **PostgreSQL:** kept for the studio (office PC). The website never connects to it.
- **PDF download:** streamed through goexperience's `/api/r2`; the bucket is never exposed.
- **Public address:** each book at `/flipbook/<short id>`, the first 8 characters of its id (e.g.
  `/fr/flipbook/89dbed3b`, `/en/flipbook/89dbed3b`; a bare `/flipbook/89dbed3b` redirects to the
  visitor's language, a full id redirects to the short one). All published books are listed at
  `/flipbook`, newest first. The slug is no longer in the URL; it names the PDF download.
- **Sharing:** the book page's "Partager" button shares `https://goexperience.travel/flipbook/<short id>`
  (no locale): share sheet on phones, copy + "Lien copié" on computers.

## Step 7 — VIP Destinations site and publishing per site

Same flow as step 6: the website learns to read books first, is tested on a book copied by hand,
then the studio learns to publish to it.

| Sub-step | Repo | Content |
| --- | --- | --- |
| V1 | event.vip | vitest · `/api/r2` serves `flipbooks/<id>/…` (`.json`, `.webp`, `.pdf`) as on goexperience; photos unchanged |
| V2 | event.vip | Install the `.tgz` · `src/lib/flipbooks.ts` reads `flipbooks/index.json` from the `vipdestinations` bucket |
| V3 | event.vip | Book page `/flipbook/<short id>` (metadata, 404, "Partager") · collection page `/flipbook` |
| ‖ | Nadhir | The studio's R2 token also writes `vipdestinations` · one test book copied there by hand, `index.json` by hand |
| V4 | test | V1–V3 on that book (local, then a Vercel preview) |
| V5 | Go-Deeper | Two sites in the studio: each book has its own publication state per site (existing ones = GO Experience) |
| V6 | Go-Deeper | "Publier" opens a window to tick one or both sites; status, "Voir sur le site" and "Dépublier" per site |
| V7 | test | End to end on both sites |

Decisions taken for step 7:
- **Repo:** `Nadhirrezig/event.vip` (package `vip-events`), Next.js 16 + next-intl on Vercel. The
  language comes from the `NEXT_LOCALE` cookie: URLs have no locale.
- **Books:** each site shows its own books. VIP Destinations books go to the `vipdestinations`
  bucket (the one the site already reads photos from), same layout as goexperience
  (`flipbooks/<id>/` + `flipbooks/index.json`, same contracts as below).
- **Addresses:** `/flipbook/<short id>` (first 8 characters of the id; a full id redirects to the
  short one), all books at `/flipbook`, newest first. No header link (as on goexperience).
- **Sharing:** "Partager" shares `https://www.vipdestinations.fr/flipbook/<short id>`.
- **Studio:** "Publier" opens a window listing GO Experience and VIP Destinations; one or both can
  be ticked. Each site has its own status, "Voir sur le site" and "Dépublier".
- **Tests:** event.vip gets vitest (dev dependency), like goexperience.
- Done in V1: `src/lib/r2-objects.ts` decides what `/api/r2` serves. Photos are any key outside
  `flipbooks/` with an image extension, cached as before (`max-age=86400,
  stale-while-revalidate=604800`); flipbook rules and headers are goexperience's. `vitest.config.ts`,
  `pnpm test`. event.vip's `pnpm lint` already failed before V1: ESLint is not installed there.
- Done in V2: `vendor/vipgroup-flipbook-0.1.0.tgz` (the file goexperience uses);
  `src/lib/flipbook-index.ts` (parsing, short ids, `/flipbook/<short id>` paths, `/api/r2` file
  URLs) and `src/lib/flipbooks.ts` (signed GET of `flipbooks/index.json`, `unstable_cache` 60 s,
  React `cache()` per request), as on goexperience; `hasR2Credentials()` in `src/lib/r2.ts`.
- Done in V3: `src/app/flipbook/[id]/page.tsx` (`force-dynamic`; full id → 308 to the short id;
  title "<title> | VIP EVENTS", canonical `https://www.vipdestinations.fr/flipbook/<short id>`;
  `labelsEn` when the cookie says English) and `src/app/flipbook/page.tsx` (newest first);
  `src/components/flipbook/` (card, Partager); `src/lib/site.ts` (`SITE_URL`, fixed, no env var);
  texts in `src/messages/{fr,en}.json` (`flipbook`, `metadata.flipbook(s)`). The root layout's
  header is solid on these pages and reserves its own height. The site brands itself "VIP EVENTS"
  and its `openGraph.url` is still `https://vip-events.com` (left as is).
- Done in V5: `PUBLISH_SITES` / `PublishSite` / `publishedSites()` in `packages/shared`.
  `BookRecord.sites` (`{ goexperience?: { publishedAt }, vipdestinations?: { publishedAt } }`)
  replaces `publishedAt`; `publication` and `publicationError` carry their `site`.
  `upgradeBookRecord` (lib/library/repository.ts) reads an old record (`publishedAt`, no site) as
  GO Experience; both repositories pass every record through it, so no migration: a record is
  rewritten in the new shape on its next change. `lib/publish/sites.ts`: name, address, bucket and
  page path per site (`R2_BUCKET`, `R2_BUCKET_VIPDESTINATIONS`, `GOEXPERIENCE_URL`,
  `VIPDESTINATIONS_URL`). `Publisher.publish(id, sites)` runs the chosen sites one after the
  other (PUBLISH_SITES order) in one background operation and stops at the first failure (sites
  done before stay online); `unpublish(id, site)`; clashes are checked against each site's own
  `index.json`. Deleting a book is refused while it is online on any site.
- Done in V6: `components/books/publish-panel.tsx`, the "Publication" card: one row per site
  (status with a coloured dot, progress, share link, "Voir sur le site", "Dépublier" with its own
  confirmation); "Publier…" (off while busy, before the conversion ends, or when the book is on
  every site) opens a window with one checkbox per site (the first site not yet online is ticked;
  online sites are ticked and disabled). `publication.waiting` lists the sites a publish will do
  next, so their rows say "En attente". `PUBLISH_SITE_NAMES` in `packages/shared`; the folder
  card's badge reads "En ligne · 2" on both sites and names them. R2's ACCESS_DENIED message now
  points at the token's access to the site's bucket.

## Architecture

```
vipgroup-app/                 pnpm workspace
├─ apps/
│  └─ studio/                 Next.js app (App Router) — runs on ONE office machine, LAN only
├─ packages/
│  ├─ converter/              Node library + CLI: PDF → images + manifest + search index
│  ├─ flipbook/               React reader component, shipped to goexperience.travel
│  └─ shared/                 Shared TypeScript types (FlipbookManifest, etc.)
├─ CLAUDE.md
└─ README.md
```

- **studio** is never deployed publicly. It runs on the office LAN (`next start -H 0.0.0.0`, kept alive with pm2; from S8a, with Docker Compose; served at https://studio.vipgroup.lan by a Caddy container with its own certificate authority).
- **converter** runs inside studio (server side) and from the CLI. Heavy work stays on the office machine.
- **flipbook** must work in any React 18/19 + Next.js app without the host's Tailwind config. It is consumed by studio (preview) and by goexperience.travel (installed from a package file committed in that repo — S1 / S3).
- Book files (images, PDF, `manifest.json`, `search.json`) go to the private Cloudflare R2 bucket used by goexperience.travel, which serves them through its own `/api/r2` route (S2, S6–S7, see notes below). Until a book is published, they live in a local folder (`./storage/flipbooks/<id>/`).

### Book output format (contract between converter and reader)

```
flipbooks/<id>/
  manifest.json      FlipbookManifest
  search.json        [{ "page": 1, "text": "..." }, ...]  (loaded only when search opens)
  original.pdf
  pages/
    001-thumb.webp     ~200 px wide
    001.webp           ~1000 px wide (default view)
    001-zoom.webp      ~2000 px wide (zoom)
```

`FlipbookManifest` (in `packages/shared`):
```ts
export interface FlipbookManifest {
  version: 1;
  id: string;            // uuid
  slug: string;
  title: string;
  pageCount: number;
  pageWidth: number;     // px of the standard image, page 1
  pageHeight: number;
  pdf: string;           // relative path, e.g. "original.pdf"
  search: string;        // relative path, e.g. "search.json"
  pages: { n: number; thumb: string; standard: string; zoom: string }[];
  createdAt: string;     // ISO
}
```
All paths in the manifest are relative to the manifest's own URL. The reader resolves them against a `baseUrl`. Change this contract only when a step says so.

### Published list (contract between studio and goexperience)

`flipbooks/index.json` in the bucket, written by the studio (S7), read server-side by goexperience (S3):
```json
{
  "version": 1,
  "books": [
    { "slug": "brochure-ete", "id": "<uuid>", "title": "…", "pageCount": 24, "publishedAt": "<ISO>" }
  ]
}
```
- Only published books are listed; slugs are unique, and so are short ids (the first 8 characters of
  `id`): goexperience skips a later book that repeats either. The studio must refuse to publish a book
  whose short id is already published (S7; 1 chance in ~4 billion per pair, but checked).
- goexperience reads it directly from R2 (signed GET, cached 60 s) and never serves it through
  `/api/r2`.

## Notes for S6–S8 — studio writes to R2 (private bucket, "option A")

- Use the existing R2 bucket `goexperience` (the one goexperience.travel already uses). It stays
  private: no public access, no r2.dev address, no custom domain, no CORS rule.
- Each book goes to `flipbooks/<id>/` with exactly the "Book output format" layout above. Upload
  every file with its Content-Type (`application/json`, `image/webp`, `application/pdf`). Upload
  the book's files first and update `index.json` last, so the site never lists a half-uploaded book.
- The studio writes with its own R2 API token: "Object Read & Write", limited to the `goexperience`
  bucket. Nadhir creates it in the Cloudflare dashboard (R2 → Manage API tokens); the keys live only
  in the office PC's `.env` (variable names in `.env.example`), never in chat or in git.
- Signing: goexperience's `src/lib/r2.ts` signs R2 requests (SigV4) with `node:crypto` only. Reuse
  that approach for PUT / DELETE if possible; ask before adding an S3 SDK.
- The Cloudflare connector ("Developer Platform") can list and inspect buckets, but cannot upload
  files, create tokens or change bucket settings.
- Done in S6: `apps/studio/lib/r2/` — `sign.ts` (SigV4 presigned URLs, checked against AWS's example
  and goexperience's signer), `client.ts` (`r2ConfigFromEnv`, PUT / DELETE / LIST with retries,
  `R2Error` with French messages), `book-sync.ts` (`uploadBookFolder`: files from the manifest,
  manifest last, then checked by listing; `deleteBookFolder`: book ids only, manifest first). Tested
  with a fake R2 only: real R2 is first used by S7's buttons. S7 adds a GET for `index.json`.
- Done in S7: `apps/studio/lib/publish/publisher.ts` runs Publier / Dépublier one at a time in the
  background (record fields `publishedAt`, `publication` progress, `publicationError`); publish =
  check `index.json` for a slug / short-id clash, upload, then add the entry; unpublish = remove the
  entry, then delete the files. Every step can run again, so an interrupted operation (cleared at
  start-up) is fixed by starting it again. `lib/r2/published-index.ts` keeps entries it did not
  write and never overwrites an unreadable `index.json`. Deleting an online book is refused.

## Notes for S8 — Docker Compose on the office PC, then PostgreSQL

- The office PC runs Windows: Docker Desktop with the WSL 2 backend, set to start with Windows.
  Images are Linux, so `sharp` and `@napi-rs/canvas` install their Linux builds in the image (no
  Windows native-module issues).
- S8a, `docker-compose.yml` + `Dockerfile` at the repo root: one `studio` service built from the repo
  (Node 22 as in `.nvmrc`, pnpm through corepack, multi-stage: install → `pnpm build` → runtime with
  `next start -H 0.0.0.0 -p 3000`); `ports: "3000:3000"` for the LAN; `env_file: .env`;
  `restart: unless-stopped` replaces pm2. Books in a named volume mounted at `/data` with
  `STORAGE_DIR=/data` (a named volume, not a OneDrive folder: faster, no sync locks). The
  conversion worker (child process) runs inside the container as today.
- Done in S8a (decisions: Docker volume, start with an empty library, no copy of the old
  `storage/`): `Dockerfile` (node:22-bookworm-slim, corepack pnpm cached at build, workspace
  layout kept so the worker is found, runs as `node`, `next start` directly), `.dockerignore`
  (no `.env`, no `storage/`), `docker-compose.yml` (project `vipgroup`, service `studio`, port 3000,
  `env_file: .env` optional, `STORAGE_DIR`/`FLIPBOOKS_DIR` forced to `/data`, volume `studio-data`,
  healthcheck, log rotation). Tested in Docker: build, healthy start, conversion, Publier, restart,
  down/up, backup and restore. The image is ~1.6 GB (whole workspace with dev tools; Next's
  `output: "standalone"` could shrink it later).
- S8b: a `postgres` service (pinned `postgres:<major>` image, named volume `postgres-data`, password
  from `.env`, not published on the LAN: only the studio reaches it), with a healthcheck the studio
  waits for. `PostgresLibraryRepository` implements `LibraryRepository`; a one-time import reads the
  existing `library.json`. No PostgreSQL install on Windows is needed. The driver is a new
  dependency: ask before adding it. Every new variable goes to `.env.example`.
- Done in S8b (decisions: `pg`, `postgres:16-alpine`): `lib/library/postgres-repository.ts` (same
  rules and messages as the JSON one; each change is a transaction holding one advisory lock;
  folders + books tables, the full BookRecord in `books.record` jsonb), `postgres-schema.ts`
  (numbered migrations, run at start-up), one-time `importJsonLibrary` (only into an empty
  database; renames the file `library.json.imported`). `lib/services.ts` picks PostgreSQL when
  `PGHOST` or `DATABASE_URL` is set (Compose sets `PG*` from `POSTGRES_PASSWORD`), else
  `library.json` (plain `pnpm dev`). Tests: `test/library-contract.ts` runs the same suite on both
  repositories; PostgreSQL tests need `TEST_DATABASE_URL` (skipped otherwise). Vitest's
  `ssr.resolve.conditions` no longer lists "import"/"module": vitest passes them to Node as
  `--conditions`, which broke `require` inside `pg`. Tested in Docker: import, conversion, Publier,
  restarts, `pg_dump` backup and restore.
- Write down backups (volume copy, `pg_dump`) and the update routine (`git pull` +
  `docker compose up -d --build`) in the README.

## Notes for HTTPS on the office network (after S8b)

- Done (decisions: our own certificate, name `studio.vipgroup.lan`, Windows PCs only; Let's
  Encrypt needs a public domain): two Compose services in `https/`.
  - `ca` (one-shot, `https/Dockerfile` + `make-ca.sh`, alpine + openssl): on the first start,
    creates a root and an intermediate (EC P-256, 10 years), both name-constrained to
    `DNS:$STUDIO_HOST`, then deletes the root key. Every start rewrites the download page in
    `/ca/public` (`vipgroup-studio-ca.cer`, `installer-certificat.cmd` elevates to install the CA
    machine-wide and maps the studio hostname in the Windows hosts file, `index.html` in French
    with the fingerprint). Volume `ca`.
  - `https` (`caddy:2-alpine`, `https/Caddyfile`): ports 80/443; Caddy's internal PKI signs
    12-hour site certificates with our intermediate and renews them; `http://` → 308 to
    `https://$STUDIO_HOST` except `/certificat` (served over HTTP so a PC without the certificate
    can install it); reverse proxy to `studio:3000`. Volume `caddy-data`.
  - `studio` no longer publishes port 3000 (`expose` only). `STUDIO_HOST` in `.env.example`
    (changing it = delete volumes `ca` and `caddy-data`, reinstall on every PC).
- Tested in Docker: trusted chain, untrusted without the root, redirects by name and IP (path and
  query kept), download page, CRLF installer, port 3000 closed, certificates for other names
  refused by the constraint, server actions through the proxy, recreate keeps the authority,
  `ca` backup and restore. Not testable here: the `.cmd` on Windows and the office DNS.

## Notes for S2–S5 — goexperience.travel (repo `Nadhirrezig/Go-expereince-Travel`)

- Next.js 16 + React 19 + next-intl, deployed on Vercel. It reads the private bucket through
  `src/app/api/r2/[...key]/route.ts` (signed GET), which today allows only `journeys/` and images.
- Extend that route for `flipbooks/<id>/…` only: allow `.json`, `.webp`, `.pdf`, keep the `..` check;
  cache pages and the PDF as immutable; send `original.pdf` with
  `Content-Disposition: attachment; filename="<slug>.pdf"`. The route already streams the body, so
  Vercel's 4.5 MB response limit does not apply; the 15 MB PDF limit keeps downloads small.
- Done in S2: Vercel's CDN does not cache a Function response on `Cache-Control: max-age` alone, so
  flipbook files are sent with `Cache-Control: public, max-age=31536000, immutable` (browsers) and
  `Vercel-CDN-Cache-Control: max-age=86400` (Vercel, one day: an unpublished book leaves the CDN
  within a day). The rules live in goexperience `src/lib/r2-objects.ts`. S5 checks
  `x-vercel-cache: HIT` on a second request.
- `src/proxy.ts` (next-intl) skips `/api`, so `/api/r2/flipbooks/…` is never locale-redirected.
- Done in S4: the book page (`src/app/[locale]/flipbook/[id]/`) is rendered on every visit
  (`force-dynamic`): with ISR, Next 16 re-rendered a cached 404 into the book's page but kept the
  404's metadata. The collection page (`/flipbook`) is ISR, 60 s. Both read the list through
  `src/lib/flipbooks.ts` (60 s cache, one read per request). `labelsEn` on `/en`.
- The reader uses same-origin URLs: `<Flipbook manifestUrl="/api/r2/flipbooks/<id>/manifest.json" />`.
  No CORS is needed, and the Download button's `download` attribute works (same origin).
- The site's existing read token already covers `flipbooks/` (R2 tokens apply to a whole bucket).
- Leave `NEXT_PUBLIC_R2_PUBLIC_BASE_URL` unset: it would make the site expect a public bucket.
- Trade-off of a private bucket: every page image passes through a Vercel function. Check that
  Vercel caches these responses (each image fetched from R2 once), and watch Vercel usage after launch.

## Stack and approved dependencies

- Node.js 22 LTS, pnpm 9+, TypeScript `strict`
- **studio**: Next.js (latest stable, App Router), Tailwind CSS v4, React 19, `pg` (PostgreSQL, from S8b),
  Tiptap (`@tiptap/react`, `@tiptap/pm`, `@tiptap/core`, `@tiptap/starter-kit`, `~3.34`, from B4;
  `@tiptap/extension-image`, from B5b), `sanitize-html` (from B4), `sharp` (blog images, from B5b)
- **converter**: `pdfjs-dist` (render + text), `@napi-rs/canvas` (Node canvas for pdfjs), `sharp` (WebP), `commander` (CLI)
- **flipbook**: `page-flip` (StPageFlip, MIT). Built with `tsup`. Styles in one plain CSS file, every class prefixed `vgf-`, theming through CSS variables (`--vgf-*`). Do NOT use turn.js (paid licence).
- Testing: `vitest`
- Lint/format: ESLint + Prettier
- Pinned in step 1: Next.js 16, React 19, TypeScript 6.0.x (typescript-eslint does not support TS 7 yet), ESLint 9 (Next's ESLint plugins do not support ESLint 10 yet).

## Conventions

- File names kebab-case; React components PascalCase.
- No `any`. Shared types live in `packages/shared`.
- Studio UI text in French (the team works in French); code, comments and commits in English.
- Client components only where needed (`"use client"` at the top of the reader entry).
- Accessibility: keyboard works everywhere, buttons have labels, focus is visible.
- `apps/studio/components/ui/glass-folder.tsx` (and its `glass-folder/` modules, `new-folder-tile.tsx`): design owned by Nadhir: change only on request.

## Commands (root)

- `pnpm dev` — studio in dev mode
- `pnpm build` — build all packages and studio
- `pnpm typecheck` · `pnpm lint` · `pnpm test`
- `pnpm convert <file.pdf> --out <dir>` — converter CLI (from step 2)
- `pnpm pack:flipbook` — reader package file for goexperience (from S1)
- `docker compose up -d --build` — studio on the office PC (from S8a; README "Run the studio with Docker"),
  at https://studio.vipgroup.lan (README "HTTPS on the office network")

## Definition of done (every step)

1. `pnpm install && pnpm build && pnpm typecheck && pnpm lint && pnpm test` pass with no errors.
2. The step's checklist can be followed by Nadhir with the exact commands you give.
3. README updated if commands or setup changed.
4. Work committed.
