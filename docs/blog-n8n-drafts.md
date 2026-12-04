# VIP VISA's n8n workflow: daily drafts (B8)

The n8n workflow **VIP VISA – Daily AI Blog Post (7 PM)** no longer publishes through vipvisa.tn's
API. Every evening it writes the day's post to the blog database as **drafts**, in English and in
French, for the team to review and publish from the studio.

```
before:  news → AI post → POST vipvisa.tn/api/blog (online at once) → email
after:   news → AI post → translate to French (the studio's translation workflow)
                        → blog_posts: one post, two drafts (en, fr), source n8n
                        → the team reviews it in the studio, then "Publier…"
```

## What the new steps do

| Node                | Does                                                                                                                                                                                                                                                                                                                              |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prepare translation | Splits the English post into four texts (title, description, labels as "a, b", the article as `<p>` paragraphs)                                                                                                                                                                                                                   |
| Translate to French | Calls the translation workflow once per text (`X-Studio-Key`), as the studio does; a failure does not stop the run                                                                                                                                                                                                                |
| Build drafts        | Makes the two versions as the studio would: slug base from the title, reading time (200 words a minute), the studio's limits (title 200, description 500, 10 labels of 50 characters), a real date. The French version is left out when its title or text is missing, empty or still in English (`french` in its output says why) |
| Save drafts to Neon | One SQL statement: one `group_id`, a `draft` row per language, `site = vipvisa`, `source = n8n`, `content_format = text`, author "VIP VISA Editorial", the first free slug (`base`, `base-2`, …)                                                                                                                                  |

- n8n writes plain text (paragraphs separated by blank lines), never HTML: the sites render HTML
  as it is, and only the studio cleans it.
- Nothing reaches vipvisa.tn until someone publishes the post in the studio (the sites read only
  `published` rows).
- The tested sources are in [docs/n8n/vipvisa-blog-drafts/](n8n/vipvisa-blog-drafts/);
  `apps/studio/test/n8n-blog-drafts.test.ts` runs them as n8n does and checks that the prompt holds
  them unchanged.

## Set it up (Nadhir)

1. **Neon credential** (n8n → Credentials → Postgres), named exactly `VIP VISA Blog (Neon)`, from
   the parts of `BLOG_DATABASE_URL` (`postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require`):
   Host, Database, User, Password, Port `5432`, SSL `Require`. "Test" must succeed.
2. **NewsAPI credential**: open `NewsAPI` (Header Auth): Name `X-Api-Key`, Value = the NewsAPI key
   (the one still written in "Fetch Today's Visa News").
3. Open the workflow, open the AI assistant and paste
   [prompt.txt](n8n/vipvisa-blog-drafts/prompt.txt) as it is.
4. Check its work against the prompt: 10 nodes in one chain, the three credentials, "Translate to
   French" set to **On Error: Continue**, the code and SQL unchanged.
5. **Execute workflow** once (a real run: it writes one draft post), then check below.
6. **Publish** the workflow (n8n keeps running the previous version until then).

## Check

- The run is green; "Build drafts" says `french: added`; "Save drafts to Neon" returns two rows
  (en, fr) with the same `group_id`.
- Studio › Blog, filters VIP VISA · Brouillon · n8n: the post is there once, with its two versions
  (French title shown).
- Open it: both tabs filled, paragraphs kept, no cover image; "Publier…" works as for any post.
- vipvisa.tn does not show it until it is published.
- To remove the test post: "Supprimer l’article".

## When something fails

- n8n → Executions shows the failed run (there is no email any more). The Neon step tries 3 times.
- Translation down or unsure: the English draft is saved alone; the team clicks "Traduire depuis la
  version anglaise" in the studio.

## Afterwards (clean-up, Nadhir)

- n8n: delete the credential `vipvisa Blog` (it was only used by the removed node).
- vipvisa: its blog API token and the Vercel "protection bypass" value were written in the
  workflow; renew both (the old workflow versions keep them in n8n's history). Nothing calls
  `POST /api/blog` any more.
- NewsAPI: the key also stays in the old versions' history; renew it if NewsAPI allows, and put
  the new one in the `NewsAPI` credential only.
