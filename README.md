# VipGroup App

Internal tool for **VIP Group** (GO Experience, VIP Visa, VIP Destinations), built by **SSI**.
Current module: **Flipbooks** — upload a PDF, convert it to a page-flip book, show it on goexperience.travel.

## Requirements

- Node.js 22 LTS (`nvm use` reads `.nvmrc`)
- pnpm 10 — enable it with `corepack enable` (version pinned in `package.json` → `packageManager`)
- Office PC: Docker Desktop (see "Run the studio with Docker")

## Structure

```
apps/studio/          Next.js app (App Router) — office LAN only
packages/converter/   PDF → images + manifest + search index (library + CLI)
packages/flipbook/    React reader component (+ @vipgroup/flipbook/styles.css)
packages/shared/      Shared TypeScript types (FlipbookManifest, …)
```

## Setup

```bash
corepack enable
pnpm install
cp .env.example .env   # no variables needed yet
pnpm build
```

## Commands (from the repo root)

| Command              | What it does                                                        |
| -------------------- | ------------------------------------------------------------------- |
| `pnpm dev`           | Builds the packages, then runs studio in dev mode on `0.0.0.0:3000` |
| `pnpm build`         | Builds shared, converter, flipbook (tsup) and studio (`next build`) |
| `pnpm start`         | Runs the built studio on `0.0.0.0:3000` (run `pnpm build` first)    |
| `pnpm typecheck`     | `tsc --noEmit` in every package                                     |
| `pnpm lint`          | ESLint in every package                                             |
| `pnpm test`          | Vitest in every package that has tests                              |
| `pnpm format`        | Prettier — rewrite all files                                        |
| `pnpm format:check`  | Prettier — check only                                               |
| `pnpm convert …`     | Converts a PDF into a flipbook folder (see below)                   |
| `pnpm pack:flipbook` | Builds the reader package file for goexperience (see below)         |
| `pnpm blog:migrate`  | Checks (or with `--apply`, updates) the shared blog table (below)   |

Run one package only: `pnpm --filter @vipgroup/flipbook test` (or `build`, `lint`, …).

The studio's PostgreSQL tests are skipped unless `TEST_DATABASE_URL` points at a server. With a
throwaway one in Docker (each a single command):

```bash
docker run -d --name vgf-test-db -e POSTGRES_PASSWORD=test -p 127.0.0.1:5433:5432 postgres:16-alpine
$env:TEST_DATABASE_URL="postgres://postgres:test@127.0.0.1:5433/postgres"; pnpm --filter @vipgroup/studio test
docker rm -f vgf-test-db
```

## Convert a PDF (CLI)

```bash
pnpm convert <file.pdf> [--out ./storage/flipbooks] [--title "…"] [--slug …] [--concurrency 2]
```

- No manual build needed: the command builds the converter first (~2 s).
- Default `--out` is `./storage/flipbooks` at the repo root (git-ignored). Each book goes to
  `<out>/<uuid>/` with `manifest.json`, `search.json`, `original.pdf` and `pages/NNN{-thumb,,-zoom}.webp`.
- Prints `page 12/48` progress, then a summary: folder, page count, size per image size, duration,
  warnings.
- Ctrl+C aborts and removes the half-written folder.
- Errors print one line and exit with code 1, e.g. `Error [PASSWORD_PROTECTED]: …`. Codes:
  `INVALID_PDF`, `PASSWORD_PROTECTED`, `EMPTY_PDF`, `TOO_LARGE` (limit 15 MB, fixed),
  `TOO_MANY_PAGES` (limit 500), `OUT_DIR_EXISTS`, `ABORTED`.

Example:

```bash
pnpm convert ~/Downloads/brochure.pdf --title "Test brochure"
```

Library use: `import { convertPdf } from "@vipgroup/converter"`. The studio runs each conversion
in a child process with `@vipgroup/converter/worker` (built by `pnpm build`).

## Run the studio with Docker (office PC)

On the office PC the studio runs with Docker Compose, which replaces pm2: a `studio` container, a
`postgres` container (PostgreSQL 16) holding the library, and an `https` container (Caddy) that
serves it at **https://studio.vipgroup.lan** (see "HTTPS on the office network" below). It needs Docker Desktop (WSL 2 backend)
with **Settings → General → Start Docker Desktop when you sign in** ticked, so both come back by
themselves after a reboot.

Once, before the first start: in the repo's `.env`, set `POSTGRES_PASSWORD` (letters and digits).
It is fixed when the database is created; changing it later does not change it there.

From the repo root, in PowerShell:

```bash
docker compose up -d --build
```

- The first build takes a few minutes. Then open https://studio.vipgroup.lan (set up once as
  described in "HTTPS on the office network"). If Windows asks, allow Docker Desktop on private
  networks.
- Ports 80 and 443 must be free on the office PC (stop IIS or any other web server). The studio
  is no longer reachable on port 3000; stop any studio started before with pm2 (`pm2 list`, then
  `pm2 delete <name>`) or with `pnpm start`.
- Settings come from the repo's `.env` (R2 keys, `GOEXPERIENCE_URL`, `POSTGRES_PASSWORD`), read
  when the containers start: after changing it, run `docker compose up -d` again. `STORAGE_DIR`,
  `FLIPBOOKS_DIR` and `PG*` from `.env` are ignored in Docker.
- The library (folders, books, publication state) is in PostgreSQL, volume
  `vipgroup_postgres-data`; the database is not reachable from the network, only by the studio.
  The converted books, uploads and the blog photos not online yet (`blog-images/`) are in the
  volume `vipgroup_studio-data`, mounted at `/data`.
  Both survive restarts, rebuilds and `docker compose down`; `docker compose down -v` **deletes
  them**.
- The first start with PostgreSQL moves an existing `library.json` (from the studio's earlier
  Docker setup) into the database, once, and renames it `library.json.imported`. The log says
  `imported library.json (…)`.

| Task                    | Command                                        |
| ----------------------- | ---------------------------------------------- |
| State                   | `docker compose ps`                            |
| Logs                    | `docker compose logs -f studio`                |
| Update after `git pull` | `docker compose up -d --build`                 |
| Stop / start again      | `docker compose stop` / `docker compose start` |

`docker compose ps` shows `studio` and `postgres` healthy and `https` up; `ca` is listed only
with `docker compose ps -a`, exited (0): it runs at each start to check the certificate authority.

**Back up** (database, books and certificate authority; preferably when nobody is converting or
publishing), one command after the other, into a folder of your choice:

```bash
docker compose exec postgres pg_dump -U vipgroup -d vipgroup --clean --if-exists -f /tmp/library.sql
docker compose cp postgres:/tmp/library.sql C:\VipGroupBackups\2026-11-15\library.sql
docker compose cp studio:/data C:\VipGroupBackups\2026-11-15\data
docker compose cp https:/ca C:\VipGroupBackups\2026-11-15\ca
```

**Restore** a backup (replaces the current library and books):

```bash
docker compose cp C:\VipGroupBackups\2026-11-15\library.sql postgres:/tmp/library.sql
docker compose exec postgres psql -U vipgroup -d vipgroup -f /tmp/library.sql
docker compose cp C:\VipGroupBackups\2026-11-15\data\. studio:/data
docker compose exec -u root studio chown -R node:node /data
docker compose restart studio
```

Restore the certificate authority only if its volume was lost (on a new PC, or after
`docker compose down -v`); otherwise every PC would need the certificate again. Before the first
`docker compose up`:

```bash
docker compose create ca
docker compose cp C:\VipGroupBackups\2026-11-15\ca\. ca:/ca
docker compose up -d --build
```

## HTTPS on the office network

The studio is served at **https://studio.vipgroup.lan**. Every `http://` address (by name or by
IP) redirects to it, except the certificate page. The certificate comes from the studio's own
certificate authority, created on the first `docker compose up` (`https/make-ca.sh`):

- it can only vouch for `studio.vipgroup.lan`, never for another site (name constraint);
- its root private key is deleted right after creation; Caddy issues and renews the site
  certificate by itself;
- it lasts 10 years; then the certificate must be installed again on each PC.

**Once, on the office network:**

1. Give the office PC a fixed IP (DHCP reservation on the router): the installer defaults to
   `192.168.1.17`.
2. On the office PC, allow ports 80 and 443 (PowerShell as administrator):

```bash
New-NetFirewallRule -DisplayName "VipGroup studio (HTTP/HTTPS)" -Direction Inbound -Protocol TCP -LocalPort 80,443 -Action Allow -Profile Private
```

**On each PC** (Chrome or Edge): open **http://studio.vipgroup.lan/certificat** (or
`http://192.168.1.17/certificat`), download the installer, run it, answer **Oui** to Windows'
question, then restart the browser. The installer needs administrator rights: it installs the
certificate machine-wide and maps `studio.vipgroup.lan` to `192.168.1.17` in the Windows hosts
file. If the office PC has a different fixed IP, edit `SERVER_IP` in `https/make-ca.sh`, then run
`docker compose up -d --build ca` before downloading the installer. The page also offers the `.cer`
file for a manual install and shows the certificate's fingerprint. Firefox keeps its own list:
set `security.enterprise_roots.enabled` to `true` in `about:config`.

To remove it from a PC, run PowerShell as administrator:
`certutil -delstore Root "VipGroup Studio CA (studio.vipgroup.lan)"`.

**Another name:** set `STUDIO_HOST` in `.env`, then (the authority is made for one name):

```bash
docker compose down
docker volume rm vipgroup_ca vipgroup_caddy-data
docker compose up -d
```

and install the new certificate on every PC (remove the old one first).

## Blog database (Neon, shared with vipvisa.tn)

The blog posts of the three sites live in one table, `blog_posts`, in vipvisa's Neon database
(Module 1). vipvisa.tn reads it live, so its migrations are run by hand, never at start-up.

1. In the repo's `.env`, set `BLOG_DATABASE_URL` to the Neon connection string (Neon → the
   project → **Connect**).
2. Before applying a migration, take a snapshot: Neon → **Branches** → **Create branch**.
3. Check what would change (nothing is written), then apply:

```bash
pnpm blog:migrate
```

```bash
pnpm blog:migrate --apply
```

On the office PC, from the studio container instead (no Node on Windows needed; run
`docker compose up -d` first if `BLOG_DATABASE_URL` was just added to `.env`):

```bash
docker compose exec studio node --experimental-strip-types scripts/blog-migrate.mjs
```

```bash
docker compose exec studio node --experimental-strip-types scripts/blog-migrate.mjs --apply
```

- Both list the migrations already applied and pending, then count the posts per site, language
  and status. The password is never printed.
- The studio needs every migration applied: after updating it, run the check and apply what is
  pending (migration 3, the unpublished changes of online posts, came with publishing; migration
  4, the list of photos a post stopped using, came with their deletion from R2).
- The pending migrations run in one transaction: if one fails, nothing changes. A migration waits at
  most 10 s for the table (vipvisa.tn holds it only while serving a page); run it again if it
  times out.
- To go back: Neon → **Branches** → the snapshot → restore it onto the main branch.
- Tests: `test/blog-schema.test.ts` uses `TEST_DATABASE_URL`, like the library tests above.

## Use the studio

On the office PC it runs with Docker (above). For development, start it with `pnpm dev` (or
`pnpm build && pnpm start` for production speed) and open http://localhost:3000, or
`http://<pc-ip>:3000` from another device on the office network.

- **Home**: the Flipbooks and Blogs cards.
- **Flipbooks** (`/flipbooks`): one glass folder per folder. Click a folder to fan out its
  flipbooks (covers); click one to open it. The `···` key of a folder: **Nouveau flipbook**
  (upload a PDF into it), **Renommer**, **Supprimer** (only when empty, never the last folder).
  The dashed folder with `+` at the end creates a folder. A first run creates "Général".
- **Nouveau flipbook**: drop or choose a PDF (15 MB at most, a fixed limit); the title comes from the file name and the slug
  from the title (a slug already used gets `-2`, `-3`…). **Convertir** shows the upload %, then
  "Page X / Y". You can close the window: the flipbook shows "Conversion X/Y" in its folder and
  drops in when it is ready. Uploads are converted one at a time, in order.
- **Folder page** (`/flipbooks/folders/<id>`): every flipbook of the folder, newest first; failed
  conversions can be removed there.
- **Flipbook page** (`/flipbooks/<id>`): the reader, the details, **Télécharger le PDF** and
  **Supprimer** (removes the record and its files; refused while the book is online).
- **Publication** (on the flipbook page): one row per site, GO Experience (goexperience.travel)
  and VIP Destinations (www.vipdestinations.fr), each with its status. **Publier…** opens a window
  to tick one or both sites (sites where the book is already online are shown ticked and greyed);
  the book is uploaded to each site's Cloudflare R2 bucket and listed there, one site after the
  other (progress "X/Y fichiers", the next site shows "En attente"). Each site shows it within
  about a minute: `/fr/flipbook/<first 8 characters of the id>` on GO Experience,
  `/flipbook/<…>` on VIP Destinations. Once online, each row has **Voir sur le site**, the link to
  share, and **Dépublier** (that site only: off its list first, then its files are deleted from
  its bucket). An error is shown in French on the row of the site concerned; starting again is
  always safe. Online books carry an "En ligne" badge in their folder ("En ligne · 2" when on both
  sites; hover it for their names).

- **Blogs** (`/blogs`, needs `BLOG_DATABASE_URL`): the posts of the three sites, from the shared
  Neon table (see "Blog database"), one line per post with its site, source (n8n or Studio), date
  and the status of each language version ("FR · Brouillon", "EN · En ligne", "EN · En ligne ·
  modifié" when saved changes are not published yet). Filters by site,
  status (a post with a draft version shows under Brouillon) and source; 50 posts per page, the
  most recently changed first. Click a title to open the post; **Nouvel article** starts one
  (below).
- **Nouvel article** (`/blogs/new`): pick a starting point. **Guide visa** (for VIP Visa),
  **Récit de voyage** (GO Experience) and **Événement** (VIP Destinations) open the post on their
  site (it can still be changed until a photo is added), with both versions, French and English,
  laid out: section titles, lists and photo blocks in place, and a grey hint in each part to
  write, and in the empty title, description and labels. A hint disappears as soon as you type in
  its part. A draft is saved with its hints and the parts still empty, so they are there again
  when it is reopened; they never go online: **Publier…** removes them, the parts left empty and
  the sections nobody wrote in (title included; a section holding a photo block, or a question
  that was written, stays), and **Aperçu** shows the post as it will be. A version whose only
  text is the template's titles cannot be published. Hints are never sent for translation. A version nobody wrote in (or translated into) is not saved, nor
  offered in **Publier…**; once the post is saved, its address keeps the template
  (`/blogs/<id>?modele=guide-visa`), so reloading the page or publishing brings that version back
  as it was (opened from the list, the post shows the missing language as "à créer").
  **Page blanche** opens an empty post (on the site of the list's filter, if any).
- **Post page** (`/blogs/<id>`, `/blogs/new`): the post as it will look. A bar stays at the top:
  one tab per language, **Français** and **Anglais**, **Traduire** (below), **Ordinateur** /
  **Téléphone** (the post at a computer's width, or in a phone's frame, 390 px wide), **Aperçu**,
  **Enregistrer**, **Publier…** and the formatting buttons. The cover is the post's header: the
  photo across the top with the labels, the title (typed right on it), the date and the reading
  time; the description follows as the introduction. **Réglages**, on the right: the site (chosen
  once, for a new post), then the open version's date, **Description Google** (also the
  introduction) and labels (also on the cover). The text is written in a Word-like editor (bold,
  italic, underline, section titles, lists, quote, link). **+ Ajouter** (in the bar, or **+**
  beside the block holding the cursor) shows the blocks, each with a small drawing: Texte, Titre
  de section, Sous-titre de section, Liste à puces, Liste numérotée, Citation, Image, **Image +
  texte** (a photo beside a text; **Photo à gauche** / **Photo à droite**) and **Deux photos**
  (side by side, each with an optional caption). A block moves with **↑** / **↓** beside it,
  Alt+Maj+↑ / Alt+Maj+↓, or by dragging its **⠿** handle. A block's photo is added with a click or
  by dropping a file on its place; on a phone, a block's parts show one under the other, the text
  first. A missing language's tab offers **Écrire la version … vous-même** (or **Traduire**,
  below).
  **Enregistrer** saves both versions together, author "VIP Group"; the HTML is cleaned first. The
  post's address (slug) is made from the title, never typed: "-2", "-3"… when the site already has
  one in that language; it follows the title until the version is first published, then never
  changes (shared links keep working). n8n's plain-text drafts open as paragraphs and are saved as
  HTML. Leaving with unsaved changes asks first; a version changed elsewhere since it was opened is
  not overwritten (reload the page).
- **Publishing** (post page): **Publier…** opens a window to tick the versions to put online (a
  version online without changes is shown ticked and greyed). Unsaved changes are saved first. A
  version needs a title, a description, some text and every photo of its layout blocks to go
  online; otherwise nothing is saved and what is missing is shown. A version online can still be edited: **Enregistrer** keeps its
  changes apart ("En ligne · modifié"), the site goes on showing the published text until
  **Publier…** again; **Annuler les modifications** goes back to what is online. **Dépublier**
  takes a version off its site (it becomes a draft again, with its changes). **Aperçu** opens the
  saved version in a new tab (its unpublished changes included) in the new design, with its own
  **Ordinateur** / **Téléphone**. goexperience.travel and www.vipdestinations.fr show posts in this
  design; vipvisa.tn takes it over later, and until then shows a block's parts one under the other.
  **Supprimer cette version** deletes a draft version when the post has two; **Supprimer
  l’article** deletes the post, all its versions and the images only it used (from its site's
  bucket), and is refused while a version is online. Every one of these asks first. vipvisa.tn
  shows a change at once, goexperience.travel (`/fr/blog`, `/en/blog`) and www.vipdestinations.fr
  (`/blog`) within a minute. Both need `BLOG_DATABASE_URL` (the same Neon connection string) in
  their Vercel settings.
- **Images** (post page): the cover (**Ajouter une photo de couverture**, or a photo dropped on the
  header; **Changer la photo** / **Retirer la couverture** on it), shown at the top of the post, on
  its card and in shared links, and **Image** in **+ Ajouter**, which also asks for a one-line
  description; an image file can also be dropped or pasted into the text. JPG, PNG, WebP, GIF or AVIF, 10 MB at
  most; the studio converts it to WebP, at most 1600 px wide, upright, without its metadata, and
  keeps it on its own disk (`<STORAGE_DIR>/blog-images/<site>/<id>.webp`): nothing reaches R2
  while the post is a draft. **Publier** first copies the photos of the versions going online to
  the post's site bucket (`blog/<id>.webp` in `vipvisa`, `goexperience` or `vipdestinations`, with
  the same R2 token as the flipbooks), then deletes the studio's copies: a photo is on the studio
  until it is online, in R2 after. If a photo cannot be copied (no R2 keys, R2 refusing), nothing
  is published and the reason is shown. Each site shows a photo at `/api/r2/blog/<id>.webp`; the
  studio shows it at `/blog-media/<site>/<id>.webp` (its own copy, else the bucket's). Once an
  image is sent for a new post, its site is fixed. Images copied from other websites are not kept; an image or a block cut and pasted within
  the post keeps its photos. A photo the post stops using (a cover changed or removed, a photo
  deleted from the text or a block, a photo sent and then replaced before the first save) is not
  deleted at **Enregistrer** (Ctrl+Z can still bring it back): it is deleted (from the studio and
  from its site's bucket) at the post's next **Publier**, **Dépublier**, **Annuler les
  modifications** or **Supprimer**, unless another post uses it. A deletion R2 refuses is tried
  again at the next of these actions. Photos sent to a post that was never saved, and that no post
  uses after 7 days, are deleted from the studio when it starts and after each **Publier**.
- **Translation** (post page, needs `BLOG_TRANSLATE_URL` and `BLOG_TRANSLATE_KEY`): one
  **Traduire** button, beside the language tabs, translates the open version into the other
  language and shows which way ("FR → EN"); on the tab of a missing language, it translates the
  other version into it. Title, description, labels, text, captions and image descriptions are
  translated; the images and the blocks' layout stay. Replacing a version that already has text asks first. The translation is saved
  at once: a draft stays a draft, and an online version keeps its published text on the site until
  **Publier…**. It is off until a version has a title. The translation is done by an n8n workflow:
  [docs/blog-translation-n8n.md](docs/blog-translation-n8n.md).
- **VIP VISA's daily post**: every evening at 7 PM, the n8n workflow "VIP VISA – Daily AI Blog
  Post" saves an AI post as drafts (English, and French through the translation workflow) on VIP
  VISA, source "n8n". Nothing goes online until the team publishes it here. Set-up, the prompt for
  n8n's assistant and the checklist: [docs/blog-n8n-drafts.md](docs/blog-n8n-drafts.md).

Books converted with `pnpm convert` appear in "Général" the next time the studio starts. A
conversion cut short by stopping the studio is shown as "Conversion interrompue".

Storage (all under `storage/`, never committed): `library.json` (folders and books, when no
PostgreSQL is configured: with Docker the library is in PostgreSQL), `flipbooks/<id>/` (converted
books, served by `/files/<id>/…`) and `uploads/` (PDFs waiting for conversion, emptied as they
finish).

| Variable                                                         | Default                          | Meaning                                                   |
| ---------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------- |
| `STORAGE_DIR`                                                    | `<repo>/storage`                 | Folder for library.json, books, uploads and blog photos   |
| `FLIPBOOKS_DIR`                                                  | `<storage>/flipbooks`            | Only the converted books, elsewhere                       |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`      | none                             | Cloudflare R2 token the studio publishes with (see below) |
| `R2_BUCKET`                                                      | `goexperience`                   | R2 bucket goexperience.travel reads                       |
| `R2_BUCKET_VIPDESTINATIONS`                                      | `vipdestinations`                | R2 bucket www.vipdestinations.fr reads                    |
| `R2_BUCKET_VIPVISA`                                              | `vipvisa`                        | R2 bucket vipvisa.tn reads (blog images)                  |
| `GOEXPERIENCE_URL`                                               | `https://goexperience.travel`    | Site address for "Voir sur le site" and share links       |
| `VIPDESTINATIONS_URL`                                            | `https://www.vipdestinations.fr` | Same, for VIP Destinations                                |
| `POSTGRES_PASSWORD`                                              | none (required by Docker)        | Password of the studio's PostgreSQL database              |
| `PGHOST`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` or `DATABASE_URL` | none                             | Outside Docker: use PostgreSQL instead of library.json    |
| `BLOG_DATABASE_URL`                                              | none                             | The shared blog table (vipvisa's Neon database)           |
| `BLOG_TRANSLATE_URL`, `BLOG_TRANSLATE_KEY`                       | none                             | n8n translation workflow and its key (no button without)  |

Set them in `.env` (see `.env.example`).

**Cloudflare R2.** Published books go to `flipbooks/<id>/` in the private R2 bucket of each site
they are published on: `goexperience` for goexperience.travel, `vipdestinations` for
www.vipdestinations.fr (setup: the "Cloudflare R2 setup guide" doc). Each bucket has its own
`flipbooks/index.json`. The studio signs its requests itself (`apps/studio/lib/r2/`, no SDK) with
its own token: "Object Read & Write" on those two buckets only. **Publier / Dépublier** (flipbook
page) use it. Books published before VIP Destinations was added count as published on GO
Experience.

Tip: keep the repo (and so `storage/`) outside OneDrive or other synced folders — every book
adds hundreds of image files, which slows conversion and can lock files during sync.

## Use the reader in a React / Next.js app

```tsx
import { Flipbook, labelsEn } from "@vipgroup/flipbook";
import "@vipgroup/flipbook/styles.css";

<Flipbook manifestUrl="https://cdn.example.com/flipbooks/<id>/manifest.json" />;
// or: <Flipbook manifest={manifest} baseUrl="https://cdn.example.com/flipbooks/<id>/" />
// options: startPage, sound, labels (French by default, labelsEn exported), className,
//          download, search, onPageChange(page), onReady(manifest)
```

Works in a Next.js server page without `dynamic(..., { ssr: false })`. The reader fills the
width of its container; its height hugs the book up to 85vh, or set one with `className`.
Theme it with the `--vgf-*` CSS variables listed at the top of
`packages/flipbook/src/styles.css`.

### Reader package file (for goexperience.travel)

The reader is not published to any registry. It ships as a package file:

```bash
pnpm pack:flipbook
```

- Builds the reader and writes `release/vipgroup-flipbook-<version>.tgz` (git-ignored here).
- goexperience and the VIP Destinations site (repo `event.vip`) commit that file under `vendor/`
  and depend on
  `"@vipgroup/flipbook": "file:vendor/vipgroup-flipbook-<version>.tgz"`. Its only dependency is
  `page-flip` (from npm); React 18 or 19 comes from the host app; the types are self-contained.
- To ship a reader change: raise `version` in `packages/flipbook/package.json`, run
  `pnpm pack:flipbook`, replace the file in both sites' `vendor/` and update the dependency.

| Prop       | Default | Effect                                                                    |
| ---------- | ------- | ------------------------------------------------------------------------- |
| `download` | `true`  | Toolbar button that downloads the original PDF as `<slug>.pdf`            |
| `search`   | `true`  | Toolbar button and in-book search (`search.json` is loaded on first open) |

Search ignores case and accents (`ete` finds "Été") and Arabic harakat; with several words it
finds pages containing all of them. It opens as a side panel when the reader is at least 720px
wide, as a bottom sheet below that.

Reader keys (only while the reader has focus): ← → turn · Home / End · + / − zoom ·
Ctrl/Cmd+F search (↑ ↓ choose a result, Enter opens it) · Esc closes search, zoom, thumbnails or
full screen. Outside the reader, Ctrl/Cmd+F stays the browser's own find.

## Open the studio from another device (office Wi-Fi)

With Docker, use https://studio.vipgroup.lan (see "HTTPS on the office network"). Without Docker:

1. `pnpm dev` (or `pnpm build && pnpm start`) on the office PC.
2. Find the PC's IP: `ipconfig` (Windows) or `ip addr` / `ifconfig` (Linux/macOS).
3. On the other device: `http://<pc-ip>:3000`.

If it does not load, allow port 3000 in the PC's firewall. In dev mode, private LAN addresses
(`192.168.*`, `10.*`, `172.*`, `*.local`) are allowed in `apps/studio/next.config.ts` →
`allowedDevOrigins`.
