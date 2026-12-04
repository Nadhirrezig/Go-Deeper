-- "Save drafts to Neon" (Postgres node, Execute Query; its one query parameter is the draft as JSON).
-- One post (one group_id) with a draft row per language, as n8n's plain text. Each slug is the
-- first free one of its site and language: the base, then base-2, base-3…
WITH input AS (
  SELECT CAST($1 AS jsonb) AS draft, gen_random_uuid() AS group_id
),
versions AS (
  SELECT input.group_id, v.key AS locale, v.value AS f, CAST(input.draft ->> 'date' AS date) AS day
  FROM input, jsonb_each(input.draft -> 'versions') AS v
)
INSERT INTO blog_posts
  (id, group_id, site, locale, status, source, content_format, slug,
   title, description, labels, content, author, date, read_time)
SELECT gen_random_uuid(), versions.group_id, 'vipvisa', versions.locale, 'draft', 'n8n', 'text',
  (SELECT candidate.slug
     FROM (SELECT versions.f ->> 'slugBase' AS slug, 1 AS n
           UNION ALL
           SELECT (versions.f ->> 'slugBase') || '-' || g, g FROM generate_series(2, 1000) AS g
          ) AS candidate
    WHERE NOT EXISTS (SELECT 1 FROM blog_posts AS taken
                       WHERE taken.site = 'vipvisa' AND taken.locale = versions.locale
                         AND taken.slug = candidate.slug)
    ORDER BY candidate.n
    LIMIT 1),
  versions.f ->> 'title', versions.f ->> 'description', versions.f -> 'labels',
  versions.f ->> 'content', 'VIP VISA Editorial', versions.day, versions.f ->> 'readTime'
FROM versions
RETURNING group_id, locale, slug, title;
