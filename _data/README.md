# `_data/`

Data files consumed by the Jekyll site (`site.data.*`) and the Cloudflare Workers API snapshot build (`api/scripts/build-data.mjs`). Changes to files in this directory trigger `api-ci.yml` and Cloudflare Workers Builds on push to `main`.

- **`curation.json`** — Server-driven Home curation config (`featured`, `featured_pool`, and `virtual_rooms`) powering `GET /api/v1/home`, `site.featured`, and `is_featured`. See [`api/README.md`](../api/README.md#server-driven-curation-_datacurationjson).
- **`image_variants.json`** — Auto-generated map of featured image paths to responsive `800w`/`1600w` WebP derivatives and intrinsic `width`/`height` dimensions for `<picture>` tags and API image metadata. Do not edit by hand—run `npm run optimize:images` ([`script/optimize-images.mjs`](../script/optimize-images.mjs)). See [`AGENTS.md`](../AGENTS.md#adding-a-new-project-or-blog-post).
- **`settings.yml`** — Site configuration for the Duet Jekyll theme and `GET /api/v1/site`: title, tagline, `favicon_image`, navigation menu, social links, colors, fonts, analytics, and search verification meta tags. See [`AGENTS.md`](../AGENTS.md#seo-favicon--template-conventions) and [`_layouts/default.html`](../_layouts/default.html).
