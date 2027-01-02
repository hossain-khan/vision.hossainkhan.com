# H.K. Vision API (Cloudflare Workers)

Public read-only REST API for [vision.hossainkhan.com](https://vision.hossainkhan.com/) exposing:

- Portfolio projects (`_projects/*.md`) with structured EXIF, extracted `quote`, galleries, and WebP variants
- Blog posts (`_posts/*.md`) with `body_markdown`, `body_markdown_clean` (no quote or gallery HTML), `body_html`, plain-text `excerpt`, extracted `quote`, galleries, images, and build-time JPEG EXIF metadata (`exif` on posts, featured images, body images, and gallery images)
- Static pages (`_pages/*.md`) and site metadata (`_data/settings.yml`)
- Cross-collection search, filtering, sorting, and offset/page pagination

The existing `photos.json` feed remains untouched for backward compatibility.

## Endpoints (`/api/v1`)

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/` or `/api/v1` | API discovery document |
| `GET` | `/studio` or `/curator` | Read-only interactive Curator Portal (content browser, slug copier, visual focal-point picker, `curation.json` builder) |
| `GET` | `/docs` or `/api/v1/docs` | Interactive OpenAPI client powered by Scalar |
| `GET` | `/api/v1/health` | Liveness check & snapshot counts |
| `GET` | `/api/v1/site` | Site title, navigation, social links, active `featured` summary, and build metadata |
| `GET` | `/api/v1/home` | Server-curated Home payload (`featured` exhibition, `virtual_rooms` shelf, and top 6 `recent_posts`) |
| `GET` | `/api/v1/curation` | Raw `_data/curation.json` config and currently resolved IDs (used by `/studio`) |
| `GET` | `/api/v1/projects` | Paginated portfolio projects (includes additive `is_featured: boolean`) |
| `GET` | `/api/v1/projects/:slug` | Single project detail |
| `GET` | `/api/v1/posts` | Paginated blog posts |
| `GET` | `/api/v1/posts/:slug` | Single blog post detail |
| `GET` | `/api/v1/pages` | Paginated static pages |
| `GET` | `/api/v1/pages/:slug` | Single page detail |
| `GET` | `/api/v1/search` | Search across projects, posts, and pages |
| `GET` | `/feed.xml` or `/api/v1/feed.xml` | Standard RSS 2.0 feed with full-res JPEG `<enclosure>` / `<media:content>` (`?type=project\|post\|all`, default `project`) |
| `GET` | `/feed.json` or `/api/v1/feed.json` | Standard JSON Feed 1.1 with downloadable `attachments[]` and `_hk_vision` EXIF/quote metadata (`?type=project\|post\|all`, default `project`) |
| `GET` | `/api/v1/openapi.json` | OpenAPI 3.1 specification |

### Query Parameters (list & search endpoints)

- `page` (default `1`), `limit` (default `20`, max `100`)
- `q` — full-text search across title, excerpt, body, camera, and focal length
- `year` — exact publication year (e.g. `2025`)
- `from`, `to` — inclusive date bounds (`YYYY-MM-DD` or ISO-8601)
- `camera` — case-insensitive match on EXIF camera name
- `lens` — case-insensitive match on EXIF focal length or raw subtitle
- `sort` — `newest` (default for projects/posts/search), `oldest`, or `title`
- `type` (`/api/v1/search` only) — `project`, `post`, or `page`

All responses include open CORS headers (`*`), `Cache-Control`, and weak `ETag` support (`304 Not Modified`).

## Server-Driven Curation (`_data/curation.json`)

The active hero exhibition and Virtual Rooms shelf are controlled by [`_data/curation.json`](../_data/curation.json) — edit and merge to `main` to update the Home screen without shipping an app update. Changes under `_data/` automatically trigger `api-ci.yml` and Cloudflare Workers Builds.

```json
{
  "featured": {
    "mode": "pinned",
    "slug": "take-the-windy-road",
    "type": "project",
    "eyebrow": "FEATURED EXHIBITION • 2026",
    "cta_label": "Enter Exhibition",
    "focal_point": { "x": 0.5, "y": 0.65 }
  },
  "featured_pool": [
    "take-the-windy-road",
    "crimson-carpet",
    "the-cactus-pot"
  ],
  "virtual_rooms": [
    "crimson-carpet",
    "the-cactus-pot",
    "tunnel-view-edge"
  ]
}
```

### How to Curate Featured & Related Items
1. Pick project slugs from `_projects/YYYY-MM-DD-<slug>.md` (the filename without the date prefix and `.md`).
2. Choose `featured.mode`:
   - **`"pinned"`** — always shows `featured.slug` (falls back to the newest project if missing/not found). Set `featured.type` to `"post"` to pin a blog post instead.
   - **`"daily_rotation"`** — deterministically rotates through valid slugs in `featured_pool` by UTC day of year (`dayOfYear % pool.length`). No redeploy is needed for daily switches.
   - **`"newest"`** (default) — always features the newest project.
3. Optionally customize:
   - **`featured.eyebrow`** — hero badge override (defaults to `"FEATURED EXHIBITION • <year>"`).
   - **`featured.cta_label`** — button label override (defaults to `"Enter Exhibition"`).
   - **`featured.focal_point`** — normalized `{ x, y }` anchor in `[0, 1]` for responsive hero cropping (`null` if omitted/invalid).
4. Set **`virtual_rooms`** to an ordered list of project slugs for the related-rooms shelf (missing slugs, duplicates, and the active `featured` item are skipped automatically; falls back to the next 12 newest projects if empty).
5. Run `npm run test:api` to validate schema + curation rules, merge to `main`, and verify live output at `https://vision-api.hossainkhan.com/api/v1/home` (note the 5-minute edge cache TTL, or append `?_cb=1`).

- **`is_featured` on `/api/v1/projects`**: reflects whether each project matches the **active resolved `featured` item** (evaluated at request time so `daily_rotation` stays accurate on the current UTC date).
- **`site.featured` on `/api/v1/site`**: lightweight `{ id, slug, type, eyebrow }` pointer for clients that only fetch `/api/v1/site`.

## Subscribing via RSS, JSON Feed, or Immich

Both public feeds require **no API key or token** and automatically honor `api_exclude: true`:

- **RSS 2.0:** `https://vision-api.hossainkhan.com/api/v1/feed.xml` (supports `?type=project`, `?type=post`, or `?type=all`). Includes `<channel><image>` aperture icon, clean `<description>` summaries, full `<content:encoded>` HTML (story, gallery photos, `<blockquote>`, and `EXIF:` footer), plus full-res `<enclosure>` / `<media:content>` JPEG links.
- **JSON Feed 1.1:** `https://vision-api.hossainkhan.com/api/v1/feed.json` (includes full-res `attachments[]` preserving original JPEG EXIF and `_hk_vision` structured metadata).
- **Automated validation:** `api-ci.yml` strictly parses generated RSS XML across all three modes (`project`, `post`, `all`) via Python's `xml.etree.ElementTree.fromstring` and validates `feed.json` against `api/openapi.json`.

### Syncing Into a Personal Immich Instance
Immich does not natively subscribe to external RSS/JSON URLs, so subscribers can run a small scheduled script (e.g. daily cron) that downloads new JPEGs from `feed.json` into a folder mounted as an Immich **External Library** (EXIF is preserved automatically, and no Immich API key is needed):

```python
#!/usr/bin/env python3
import json, os, urllib.request

FEED_URL = "https://vision-api.hossainkhan.com/api/v1/feed.json"
OUT_DIR = "/path/to/immich-external-library/hk-vision"
os.makedirs(OUT_DIR, exist_ok=True)

req = urllib.request.Request(FEED_URL, headers={"User-Agent": "hk-vision-immich-sync/1.0"})
feed = json.load(urllib.request.urlopen(req, timeout=20))

for item in feed["items"]:
    for att in item.get("attachments", []):
        name = os.path.basename(att["url"].split("?")[0])
        dest = os.path.join(OUT_DIR, name)
        if not os.path.exists(dest):
            img_req = urllib.request.Request(att["url"], headers={"User-Agent": "hk-vision-immich-sync/1.0"})
            with urllib.request.urlopen(img_req, timeout=30) as r, open(dest, "wb") as f:
                f.write(r.read())
            print("Saved:", name)
```

## Excluding Content from the Public API

Everything in `_projects/`, `_posts/`, and `_pages/` is included by default. To keep an item out of the public API (e.g. portraits), add this to its YAML front matter:

```yaml
api_exclude: true
```

Draft items with `published: false` are also excluded automatically.

## Local Commands

All scripts use zero external npm dependencies (Node.js 20+):

```bash
cd api
npm run build   # Generates src/generated/content.json & validates it
npm test        # Builds snapshot, validates schema, runs node:test suite
npm run dev     # Starts local Wrangler dev server
```

From the repo root you can also run `npm run build:api` and `npm run test:api`.

## Connect to Cloudflare (Auto-Deploy on Push)

1. In the **Cloudflare Dashboard**, go to **Workers & Pages** → **Create** → **Import a repository**.
2. Select `hossain-khan/vision.hossainkhan.com` on GitHub.
3. Configure the build settings:
   - **Root directory:** `api`
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
   - **Production branch:** `main`
4. Deploy. On every push to `main` (including any new post or project), Cloudflare runs `npm run build`, regenerates `api/src/generated/content.json` from the repo's Markdown files, validates it, and deploys the updated Worker atomically.
5. Custom domain configured in **Settings → Domains & Routes**: `https://vision-api.hossainkhan.com` (interactive docs at `https://vision-api.hossainkhan.com/docs`).

## How Automatic Updates Work

Because `api/src/generated/content.json` is gitignored and built fresh on every deploy by Cloudflare Workers Builds' `npm run build` step (and locally via `npm run dev` / `npm run deploy`), adding a new Markdown file to `_posts/` or `_projects/` and merging to `main` automatically exposes it in the API with no manual sync step.
