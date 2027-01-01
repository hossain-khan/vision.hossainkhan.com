# Agent Instructions for vision.hossainkhan.com

## Overview
Personal photography portfolio and blog using **Jekyll 3.10.0** (customized Duet theme), paired with a zero-dependency **Cloudflare Workers REST API** (`api/`) that automatically publishes every project, blog post, and static page on merge to `main`.

- **Site:** https://vision.hossainkhan.com/
- **API:** https://vision-api.hossainkhan.com/api/v1
- **Interactive API Docs (Scalar):** https://vision-api.hossainkhan.com/docs
- **Curator Portal (Studio):** https://vision-api.hossainkhan.com/studio
- **Feeds (no auth):** https://vision-api.hossainkhan.com/api/v1/feed.xml (RSS 2.0) & https://vision-api.hossainkhan.com/api/v1/feed.json (JSON Feed 1.1)
- **OpenAPI 3.1 Spec:** https://vision-api.hossainkhan.com/api/v1/openapi.json
- **Legacy JSON Feed:** https://vision.hossainkhan.com/photos.json (kept for backward compatibility)

**Tech Stack:** Ruby 3.2+, Jekyll 3.10.0, Liquid, SCSS (`color-scheme`, `light-dark()`, View Transitions, Scroll-Snap, Scroll-Driven Animations), vanilla ES module JS (`js/site.js`, zero jQuery), Cloudflare Workers (`api/`, zero npm dependencies, Node.js 20+), Playwright/axe-core tests & `cwebp` WebP optimization, JSON Schema / OpenAPI 3.1

**Critical:** Never commit `_site/`, `node_modules/`, or `api/src/generated/` (all already in `.gitignore`).

## Environment Setup & Build

**ALWAYS set these environment variables first for Ruby/Jekyll commands:**
```bash
export GEM_HOME="$HOME/.gem"
export PATH="$HOME/.gem/bin:$PATH"
```

**First-time setup:**
```bash
export GEM_HOME="$HOME/.gem" && export PATH="$HOME/.gem/bin:$PATH"
bundle install        # Jekyll 3.10.0, jekyll-paginate, jekyll-sitemap, kramdown-parser-gfm
npm ci                # Playwright & axe-core test deps
```

**Build & serve site:**
```bash
export GEM_HOME="$HOME/.gem" && export PATH="$HOME/.gem/bin:$PATH"
bundle exec jekyll build   # Output: _site/ (~1-2 seconds)
bundle exec jekyll serve   # http://127.0.0.1:4000/ (add --host 0.0.0.0 for Codespaces)
```

**Build & test Cloudflare Workers API (`api/`):**
```bash
npm run build:api          # Exports _projects/_posts/_pages/_data -> api/src/generated/content.json & validates
npm run test:api           # Builds snapshot, validates schema, runs node --test (includes OpenAPI drift check)
```

**JSON validation (required if modifying `photos.json`):**
```bash
ajv validate -s photos-schema.json -d photos.json
```

## Project Structure

**Root SEO & Manifest Files:**
- `favicon.ico` — Multi-size PNG-in-ICO (16/32/48) generated from `images/hk_vision_app_site_logo.png`
- `images/favicon.svg` — Vector 6-blade hexagonal aperture favicon (`#f2784b`)
- `site.webmanifest` — Web App Manifest (`name`, `theme_color: #F2784B`, `background_color: #0E0F11`, `any maskable` icons; mirrored in `images/favicon/site.webmanifest`)
- `robots.txt` — Allows crawling and points to `https://vision.hossainkhan.com/sitemap.xml`

**Key Files:**
- `_config.yml` — Jekyll config (collections: `pages`/`posts`/`projects`, `paginate: 6`, plugins: `jekyll-paginate`/`jekyll-sitemap`, excludes `api/` and `AGENTS.md`)
- `Gemfile` / `Gemfile.lock` — Ruby dependencies (commit lock file)
- `package.json` / `package-lock.json` — Root test, WebP, and API convenience scripts (`build:api`, `test:api`)
- `photos.json` / `photos-schema.json` — Legacy public scenery feed & JSON Schema
- `_data/settings.yml` — Theme settings (title, `favicon_image: /images/favicon.svg`, colors, fonts, menu, social links, analytics, search verification meta tags)
- `_data/curation.json` — Server-driven Home curation config (`featured`, `featured_pool`, `virtual_rooms`) consumed by `GET /api/v1/home`, `site.featured`, and `is_featured`
- `_data/image_variants.json` — Auto-generated WebP `800w`/`1600w` paths & intrinsic dimensions for `<picture>` tags
- `script/optimize-images.mjs` — Generates responsive WebP derivatives via `cwebp` and updates `_data/image_variants.json`
- `script/check-site.mjs` — Static validator for internal links, `src`/`srcset` assets, and `photos.json` `featured_photos` paths
- `tests/site.spec.js` — Playwright smoke, responsive layout, theme, lightbox/carousel, SEO/favicon, and axe-core accessibility tests

**Site Directories:**
- `_layouts/` — `default.html` (canonical, auto meta descriptions, OpenGraph, Twitter Card, JSON-LD, favicons, native `<dialog>` lightbox), `page.html`, `post.html`, `project.html`, `category.html`
- `_includes/` — `header.html`, `footer.html`, `contact-form.html`, `socials.html`
- `_pages/` — Static pages: `about.md`, `contact.md`, `thanks.md`
- `_posts/` — Blog posts (`YYYY-MM-DD-title.md` → `/blog/:slug`)
- `_projects/` — Portfolio projects (`YYYY-MM-DD-title.md` → `/project/:slug`)
- `_sass/` — SCSS partials (`_basic.scss`, `_darkmode.scss`, `_mixins.scss`, `_plugins.scss`, `_reset.scss`)
- `css/` — Main stylesheets (`style.scss`, `style-dark.scss`)
- `js/` — Vanilla ES module script (`site.js`, zero jQuery)
- `images/` — Static images (`front-page/`, `YYYY-MM/`, `favicon/`, and generated `webp/` derivatives)
- `_site/` — **BUILD ARTIFACT — DO NOT COMMIT**

**API Directory (`api/` — Cloudflare Workers):**
- `api/wrangler.toml` — Worker name `vision-hossainkhan-com-api-server`; `SITE_URL` MUST stay `https://vision.hossainkhan.com` (used to build absolute site/image URLs)
- `api/package.json` / `api/package-lock.json` — Zero runtime deps; **`package-lock.json` MUST remain committed** because Cloudflare Workers Builds runs `npm clean-install`
- `api/src/index.js` — Worker router for `/api/v1/{health,site,home,curation,projects,posts,pages,search,feed.xml,feed.json,openapi.json}` + Studio portal (`/studio`, `/curator`) + Scalar docs (`/docs`, `/api/v1/docs`) + root feed aliases (`/feed.xml`, `/feed.json`); supports `?page=`, `?limit=`, `?q=`, `?year=`, `?from=`, `?to=`, `?camera=`, `?lens=`, `?sort=`, `?type=`, CORS `*`, `Cache-Control` (`max-age=300`), and weak `ETag`/`304`
- `api/src/feeds.js` — Zero-dependency RSS 2.0 and JSON Feed 1.1 generators (`?type=project|post|all`, default `project`), exposing full-res original JPEG enclosures/attachments preserving EXIF
- `api/src/studio.js` — Zero-dependency read-only Curator Portal HTML/CSS/JS (curation builder, focal-point picker, 7-day UTC rotation preview, content browser with 1-click slug/ID/`photos.json` copy, front-matter generator)
- `api/src/curation.js` — Request-time resolver for `_data/curation.json` (`pinned`, `daily_rotation` by UTC day of year, `newest` default); powers `GET /api/v1/home` (`featured`, `virtual_rooms`, top 6 `recent_posts`), `site.featured`, and `is_featured` on project items
- `api/scripts/build-data.mjs` — Exports `_projects/`, `_posts/`, `_pages/`, `_data/settings.yml`, `_data/curation.json`, and `_data/image_variants.json` to gitignored `api/src/generated/content.json`. Skips dotfiles (`.*`), underscore files (`_*`), files without YAML front matter, and items with `api_exclude: true` or `published: false`. Extracts `quote` (`{ raw, text, author }`), `body_markdown_clean` (no quote or gallery HTML), `galleries`, and `images`.
- `api/scripts/exif.mjs` — Zero-dependency pure Node.js JPEG APP1 EXIF reader; populates `exif` on `featured_image`, `images[]`, `galleries[].images[]`, blog posts, and fills missing fields (e.g. `iso`) on projects.
- `api/schemas/content-snapshot.schema.json` & `api/schemas/validate.mjs` — Snapshot contract & zero-dependency validator
- `api/openapi.json` — Full OpenAPI 3.1 spec (33 component schemas + live examples); `/api/v1/openapi.json` dynamically sets `servers[0].url` to the request origin
- `api/test/api.test.mjs` — Built-in `node:test` suite including an **automated OpenAPI drift check** verifying `$ref`s, discovery routes, and payload keys match `openapi.json`

## CI/CD — 8 GitHub Actions (run on push/PR to `main`)

All `actions/*` steps use the latest major versions (`checkout@v7`, `setup-node@v7`, `upload-artifact@v7`, `setup-java@v6`).

1. **`api-ci.yml`** — Verifies `api/package-lock.json` via `npm ci`, builds snapshot, validates schema, runs `node --test` + OpenAPI drift check (runs on changes to `api/**`, `_projects/**`, `_posts/**`, `_pages/**`, `_data/**`)
2. **`site-regression-ci.yml`** — Builds Jekyll (`--future`), runs `npm run check:site` and Playwright E2E/SEO/a11y suite (`npm test`)
3. **`jekyll-docker.yml`** — Docker build with `jekyll/builder:latest`, runs `jekyll build --future`
4. **`jekyll.yml`** — Standard build + PR stats
5. **`validate-json-nodejs.yml`** — Node 22: `ajv validate -s photos-schema.json -d photos.json`
6. **`justify-json.yml`** — Java 21: Justify CLI v3.0.0-RC1 JSON validation
7. **`json-api-validator.yml`** — Docker: `orrosenblatt/validate-json-action`
8. **`codeql-analysis.yml`** — JavaScript security scanning (weekly + push/PR)

**Cloudflare Workers Builds (auto-deploy on push to `main`):**
- Root directory: `api`
- Build command: `npm run build` (do **not** duplicate `[build]` inside `api/wrangler.toml`)
- Deploy command: `npx wrangler deploy`
- Custom domain: `vision-api.hossainkhan.com` (single-level subdomain required for free Cloudflare Universal SSL; two-level `api.vision.hossainkhan.com` fails TLS without Advanced Certificate Manager)

## Adding a New Project or Blog Post

1. **Place original images in the right folder:**
   - Portfolio projects: `images/front-page/` (create a resized crop preserving aspect ratio for `featured_image`, e.g. `1600x957` or `1600x1100`, and keep the full-res original JPEG for the body so full EXIF is preserved).
   - Blog posts & galleries: `images/YYYY-MM/` (create the month folder if needed).
   - **Never commit non-web source files** (`.pxd`, `.psd`, `.tiff`, `.raw`).
2. **Create the Markdown file** (`_projects/YYYY-MM-DD-title.md` or `_posts/YYYY-MM-DD-title.md`):
   ```yaml
   ---
   title: 'Your Title'
   subtitle: 'f: 1.68, t: 1/500, l: 6.9mm, Pixel 11 Pro' # EXIF for projects; omit for blog posts
   date: YYYY-MM-DD HH:MM:SS
   featured_image: '/images/front-page/your-image-1600x957.jpg'
   # api_exclude: true  # Optional: omit from the public Cloudflare Workers API (e.g. portraits)
   ---
   ```
   - Always include descriptive `alt` text on body and gallery images.
   - Quotes (`> "Quote" - Author`) are automatically parsed into `quote` and stripped from `body_markdown_clean` by the API.
   - Galleries (`<div class="gallery" data-columns="1">...</div>` for carousel, `2+` for grid) are parsed into `galleries[]` with per-image JPEG EXIF and stripped from `body_markdown_clean`.
3. **Generate responsive WebP variants & update `_data/image_variants.json`:**
   ```bash
   # Requires cwebp (macOS: brew install webp | Ubuntu: sudo apt install webp)
   npm run optimize:images
   ```
   - Commit both `images/webp/...` files and `_data/image_variants.json`. Animated `.gif` featured images are skipped automatically.
4. **Update curation (optional, for featured projects):**
   - Edit `_data/curation.json` to pin the new slug (`featured.slug`), add it to `featured_pool` (for `daily_rotation`), or order it in `virtual_rooms` (see `api/README.md`). Missing slugs and the active `featured` item are skipped automatically in `virtual_rooms`.
5. **Update `photos.json` (optional, scenery photos only — no portraits of individuals):**
   - **Convention:** Post-2019 projects are appended chronologically to the end of `blog_photos` (matching *The Cactus Pot*, *Crimson Carpet*, etc.). Validate against `photos-schema.json`.
6. **Verify before opening a PR:**
   ```bash
   export GEM_HOME="$HOME/.gem" && export PATH="$HOME/.gem/bin:$PATH"
   bundle exec jekyll build && npm test
   npm run test:api
   ajv validate -s photos-schema.json -d photos.json  # if photos.json changed
   ```
7. **Merge to `main`:** Both GitHub Pages and the Cloudflare Workers API auto-deploy.

## SEO, Favicon & Template Conventions
- **Favicons:** Primary icon is vector `images/favicon.svg` (high-contrast `#f2784b` aperture ring on both light & dark tab bars), paired with `favicon.ico` (root + `images/`), `favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon.png` (180×180 from full-bleed `images/hk_vision_app_icon.png`), and `site.webmanifest`. Regenerate all PNG/ICO icons from the 512×512 masters if the logo changes.
- **Meta descriptions:** `_layouts/default.html` uses `page.description` when present, otherwise auto-generates from `page.content` (NOT layout-wrapped `content`, so headings/EXIF pills/dates aren't repeated) trimmed of any duplicate leading `page.title`, truncated to 160 chars.
- **JSON-LD:** `/` outputs `WebSite` + `Person` (with `sameAs` social URLs); posts output `BlogPosting`; projects output `Photograph` (with `exifData`).
- **`404.html`:** Sets `noindex: true` (`meta name="robots" content="noindex, follow"`).
- **Theme:** Colors/fonts in `_data/settings.yml` and `_sass/_darkmode.scss`; media-aware light/dark `theme-color` tags live in `_layouts/default.html`.

## Common Issues & Gotchas

- **Jekyll Liquid empty YAML strings:** `setting[1] != blank` can evaluate empty `""` strings as truthy in Jekyll 3.10. Always `| default: "" | strip` and compare `!= ""` (as done in `Person.sameAs` in `_layouts/default.html`).
- **Dotfiles in collections:** `_projects/.README-front-page.md` and `_posts/.README-blogs.md` exist as author notes. Jekyll ignores them automatically, and `api/scripts/build-data.mjs` filters out `.*`, `_*`, and files without leading `---` front matter.
- **Brittle Playwright assertions:** Do not hardcode exact `nav.project-nav a.project-nav__link` counts on a specific project slug (adding a newer project changes edge links from `1` to `2`). Assert `1..2` instead.
- **API edge caching:** Responses use `Cache-Control: public, max-age=300, stale-while-revalidate=86400`; previously cached URLs can take up to 5 minutes to reflect a fresh deploy unless cache-busted (e.g. `?_cb=1`).
- **OpenAPI drift:** When adding/renaming fields or routes in `api/`, update `api/openapi.json` and `api/schemas/content-snapshot.schema.json` (CI drift check in `api/test/api.test.mjs` enforces this). Adding new posts/projects requires **no** OpenAPI change.
- **Gem permission error:** Always export `GEM_HOME="$HOME/.gem"` and `PATH="$HOME/.gem/bin:$PATH"`.
- **Bundler mismatch / Sass deprecation warnings:** Let bundler use the version in `Gemfile.lock`; Sass deprecation warnings during `bundle install` are harmless.
- **`_site/` committed by mistake:** `git rm -r --cached _site`.

**GitHub CLI (`gh`) Sandbox Workaround:**
If `gh` hits permission errors or hook interceptions inside an agent sandbox:
1. Pass `--repo hossain-khan/vision.hossainkhan.com` explicitly.
2. Run inside a clean shell:
   ```bash
   zsh -f -c 'gh pr create --repo hossain-khan/vision.hossainkhan.com ...'
   ```

## Quick Command Reference
```bash
export GEM_HOME="$HOME/.gem" && export PATH="$HOME/.gem/bin:$PATH"
bundle install && npm ci
npm run optimize:images         # Generate 800w/1600w WebP + _data/image_variants.json
bundle exec jekyll build        # Build Jekyll site -> _site/
npm test                        # check-site.mjs + Playwright E2E/SEO/a11y suite
npm run test:api                # Build API snapshot + validate + node:test + OpenAPI drift check
bundle exec jekyll serve        # Local dev server at http://127.0.0.1:4000/
ajv validate -s photos-schema.json -d photos.json
```
