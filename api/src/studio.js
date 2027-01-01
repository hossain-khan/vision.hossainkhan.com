/**
 * Zero-dependency interactive Curator Portal ("H.K. Vision Studio")
 * served directly from the Cloudflare Worker at `GET /studio` (and `/curator`).
 *
 * Read-only, no auth required, no external CDN dependencies. Reads live
 * same-origin `/api/v1/*` endpoints to browse content, copy slugs/IDs/snippets,
 * and interactively compose `_data/curation.json`.
 */

export function renderStudioHtml(siteTitle = 'H.K. Vision') {
  const safeTitle = String(siteTitle)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <meta name="robots" content="noindex, nofollow" />
  <title>${safeTitle} Studio — Curator Portal</title>
  <link rel="icon" href="https://vision.hossainkhan.com/images/favicon.svg" type="image/svg+xml" />
  <style>
    :root {
      color-scheme: light dark;
      --bg: light-dark(#f6f5f2, #0e0f11);
      --surface: light-dark(#ffffff, #17191d);
      --surface-2: light-dark(#f0eee9, #202329);
      --border: light-dark(#dfdcd5, #2b2f38);
      --text: light-dark(#1d2026, #f1f2f4);
      --muted: light-dark(#626a75, #9aa2b1);
      --accent: #f2784b;
      --accent-soft: light-dark(rgba(242, 120, 75, 0.12), rgba(242, 120, 75, 0.18));
      --ok: light-dark(#1f7a4c, #52c788);
      --warn: light-dark(#a15c00, #f5b450);
      --danger: light-dark(#b42318, #f97066);
      --radius: 12px;
      --radius-sm: 8px;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
    }

    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: var(--bg); color: var(--text); font-family: var(--sans); line-height: 1.45; }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    button, input, select, textarea { font: inherit; color: inherit; }

    .topbar {
      position: sticky; top: 0; z-index: 30;
      display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap;
      padding: 0.85rem 1.25rem;
      background: color-mix(in srgb, var(--surface) 92%, transparent);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
    }
    .brand { display: flex; align-items: center; gap: 0.7rem; }
    .brand svg { width: 28px; height: 28px; flex: none; }
    .brand h1 { margin: 0; font-size: 1.05rem; letter-spacing: -0.02em; }
    .brand-sub { font-size: 0.78rem; color: var(--muted); }
    .topbar-links { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }

    .wrap { max-width: 1280px; margin: 0 auto; padding: 1.25rem; }

    .stats { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem; }
    .pill {
      display: inline-flex; align-items: center; gap: 0.35rem;
      padding: 0.25rem 0.65rem; border-radius: 999px;
      font-size: 0.76rem; font-weight: 600;
      background: var(--surface-2); color: var(--muted);
      border: 1px solid var(--border);
    }
    .pill--accent { background: var(--accent-soft); color: var(--accent); border-color: color-mix(in srgb, var(--accent) 40%, transparent); }
    .pill--ok { color: var(--ok); }
    .pill--warn { color: var(--warn); }

    .tabs { display: flex; gap: 0.35rem; border-bottom: 1px solid var(--border); margin-bottom: 1.25rem; overflow-x: auto; }
    .tab {
      appearance: none; background: transparent; border: none; border-bottom: 2px solid transparent;
      padding: 0.65rem 1rem; font-size: 0.9rem; font-weight: 600; color: var(--muted);
      cursor: pointer; white-space: nowrap;
    }
    .tab[aria-selected="true"] { color: var(--text); border-bottom-color: var(--accent); }
    .tab:hover { color: var(--text); }

    .panel[hidden] { display: none; }

    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem;
      padding: 0.42rem 0.78rem; border-radius: var(--radius-sm);
      border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
      font-size: 0.8rem; font-weight: 600; cursor: pointer; text-decoration: none;
      white-space: nowrap;
    }
    .btn:hover { border-color: var(--accent); text-decoration: none; }
    .btn--primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    .btn--primary:hover { filter: brightness(1.06); }
    .btn--ghost { background: transparent; }
    .btn--danger { color: var(--danger); }
    .btn--sm { padding: 0.28rem 0.56rem; font-size: 0.74rem; }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }

    .builder-grid { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr); gap: 1.25rem; align-items: start; }
    @media (max-width: 960px) { .builder-grid { grid-template-columns: 1fr; } }
    .sticky-col { position: sticky; top: 4.5rem; }
    @media (max-width: 960px) { .sticky-col { position: static; } }

    .card {
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 1rem 1.1rem; margin-bottom: 1rem;
    }
    .card h2 { margin: 0 0 0.75rem; font-size: 0.96rem; letter-spacing: -0.01em; display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
    .card h3 { margin: 0.9rem 0 0.45rem; font-size: 0.82rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .hint { font-size: 0.78rem; color: var(--muted); margin: 0.25rem 0 0; }

    .field { margin-bottom: 0.8rem; }
    .field label { display: block; font-size: 0.78rem; font-weight: 600; color: var(--muted); margin-bottom: 0.3rem; }
    .field input[type="text"], .field input[type="number"], .field select, .field textarea {
      width: 100%; padding: 0.5rem 0.65rem; border-radius: var(--radius-sm);
      border: 1px solid var(--border); background: var(--bg); color: var(--text); font-size: 0.88rem;
    }
    .field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
    @media (max-width: 560px) { .field-row { grid-template-columns: 1fr; } }

    .segmented { display: inline-flex; background: var(--surface-2); padding: 0.22rem; border-radius: var(--radius-sm); border: 1px solid var(--border); gap: 0.2rem; flex-wrap: wrap; }
    .segmented button {
      border: none; background: transparent; padding: 0.38rem 0.75rem; border-radius: 6px;
      font-size: 0.8rem; font-weight: 600; color: var(--muted); cursor: pointer;
    }
    .segmented button[aria-pressed="true"] { background: var(--surface); color: var(--text); box-shadow: 0 1px 2px rgba(0,0,0,0.12); }

    /* Interactive hero & focal point picker */
    .hero-picker {
      position: relative; width: 100%; aspect-ratio: 16 / 9; border-radius: var(--radius-sm);
      overflow: hidden; background: var(--surface-2); border: 1px solid var(--border); cursor: crosshair;
      margin-top: 0.5rem;
    }
    .hero-picker img { width: 100%; height: 100%; object-fit: cover; display: block; pointer-events: none; }
    .hero-dot {
      position: absolute; width: 22px; height: 22px; border-radius: 999px;
      border: 2.5px solid #fff; background: rgba(242, 120, 75, 0.85);
      box-shadow: 0 0 0 2px rgba(0,0,0,0.45);
      transform: translate(-50%, -50%); pointer-events: none;
    }
    .hero-preview-overlay {
      position: absolute; inset: auto 0 0 0; padding: 2.4rem 1rem 0.9rem;
      background: linear-gradient(to top, rgba(14,15,17,0.88), transparent);
      color: #fff; pointer-events: none;
    }
    .hero-eyebrow { font-size: 0.68rem; font-weight: 700; letter-spacing: 0.08em; color: #f6b092; }
    .hero-title { font-size: 1.15rem; font-weight: 700; margin: 0.15rem 0 0.2rem; }
    .hero-meta { font-size: 0.72rem; opacity: 0.82; }

    /* Sortable / editable lists */
    .item-list { display: flex; flex-direction: column; gap: 0.45rem; }
    .list-row {
      display: grid; grid-template-columns: 52px minmax(0, 1fr) auto; gap: 0.65rem; align-items: center;
      padding: 0.45rem; border-radius: var(--radius-sm);
      border: 1px solid var(--border); background: var(--bg);
    }
    .list-row img { width: 52px; height: 36px; object-fit: cover; border-radius: 5px; background: var(--surface-2); }
    .list-row-title { font-size: 0.84rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .list-row-sub { font-size: 0.72rem; color: var(--muted); font-family: var(--mono); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .list-row-actions { display: flex; gap: 0.25rem; align-items: center; }

    .add-row { display: flex; gap: 0.5rem; margin-top: 0.65rem; }
    .add-row select { flex: 1; min-width: 0; }

    .schedule { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 0.45rem; margin-top: 0.6rem; }
    .sched-day {
      padding: 0.45rem 0.6rem; border-radius: var(--radius-sm);
      border: 1px solid var(--border); background: var(--bg); font-size: 0.76rem;
    }
    .sched-day--today { border-color: var(--accent); background: var(--accent-soft); }
    .sched-date { font-weight: 700; color: var(--muted); font-size: 0.7rem; }
    .sched-day--today .sched-date { color: var(--accent); }
    .sched-slug { font-family: var(--mono); font-size: 0.72rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    pre.code {
      margin: 0; padding: 0.85rem; border-radius: var(--radius-sm);
      background: var(--bg); border: 1px solid var(--border);
      font-family: var(--mono); font-size: 0.76rem; line-height: 1.5;
      overflow-x: auto; max-height: 360px; white-space: pre;
    }
    .actions-bar { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.7rem; }

    /* Content browser */
    .filters { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: center; margin-bottom: 1rem; }
    .filters input[type="search"] {
      flex: 1; min-width: 220px; padding: 0.5rem 0.75rem;
      border-radius: var(--radius-sm); border: 1px solid var(--border);
      background: var(--surface); font-size: 0.88rem;
    }
    .filters select { padding: 0.5rem 0.65rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface); font-size: 0.84rem; }

    .catalog-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 0.9rem; }
    .item-card {
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
      overflow: hidden; display: flex; flex-direction: column;
    }
    .item-thumb { width: 100%; aspect-ratio: 16 / 10; object-fit: cover; background: var(--surface-2); display: block; }
    .item-body { padding: 0.75rem 0.85rem; display: flex; flex-direction: column; gap: 0.45rem; flex: 1; }
    .item-badges { display: flex; flex-wrap: wrap; gap: 0.3rem; }
    .item-title { margin: 0; font-size: 0.95rem; font-weight: 700; }
    .item-meta { font-size: 0.74rem; color: var(--muted); }
    .slug-box {
      font-family: var(--mono); font-size: 0.72rem; color: var(--text);
      background: var(--bg); border: 1px solid var(--border); border-radius: 6px;
      padding: 0.28rem 0.5rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .copy-grid { display: flex; flex-wrap: wrap; gap: 0.3rem; margin-top: auto; padding-top: 0.35rem; }

    .snippet-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 1rem; }

    .toast {
      position: fixed; bottom: 1.25rem; left: 50%; transform: translateX(-50%) translateY(16px);
      background: #17191d; color: #fff; padding: 0.55rem 1rem; border-radius: 999px;
      font-size: 0.82rem; font-weight: 600; box-shadow: 0 8px 24px rgba(0,0,0,0.3);
      opacity: 0; pointer-events: none; transition: opacity 0.18s ease, transform 0.18s ease; z-index: 60;
      border: 1px solid rgba(255,255,255,0.12);
    }
    .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
    .warn-list { margin: 0.5rem 0 0; padding-left: 1.15rem; font-size: 0.78rem; color: var(--warn); }
    .loading { padding: 3rem 1rem; text-align: center; color: var(--muted); }
    .error-banner { padding: 1rem; border-radius: var(--radius); border: 1px solid var(--danger); color: var(--danger); background: var(--surface); margin-bottom: 1rem; }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <svg viewBox="0 0 512 512" aria-hidden="true">
        <defs><clipPath id="iris"><circle cx="256" cy="256" r="231"/></clipPath></defs>
        <circle cx="256" cy="256" r="254" fill="#f2784b"/>
        <g clip-path="url(#iris)">
          <circle cx="256" cy="256" r="231" fill="#000"/>
          <g stroke="#f2784b" stroke-width="23">
            <line x1="195" y1="162.5" x2="500" y2="162.5"/>
            <line x1="195" y1="162.5" x2="500" y2="162.5" transform="rotate(60 256 256)"/>
            <line x1="195" y1="162.5" x2="500" y2="162.5" transform="rotate(120 256 256)"/>
            <line x1="195" y1="162.5" x2="500" y2="162.5" transform="rotate(180 256 256)"/>
            <line x1="195" y1="162.5" x2="500" y2="162.5" transform="rotate(240 256 256)"/>
            <line x1="195" y1="162.5" x2="500" y2="162.5" transform="rotate(300 256 256)"/>
          </g>
        </g>
      </svg>
      <div>
        <h1>${safeTitle} Studio</h1>
        <div class="brand-sub">Read-only curator dashboard &amp; copy/paste builder</div>
      </div>
    </div>
    <nav class="topbar-links" aria-label="Quick links">
      <a class="btn btn--ghost" href="/docs" target="_blank" rel="noopener">API Docs (Scalar)</a>
      <a class="btn btn--ghost" href="/api/v1/openapi.json" target="_blank" rel="noopener">OpenAPI</a>
      <a class="btn btn--ghost" href="https://vision.hossainkhan.com" target="_blank" rel="noopener">Live Site</a>
      <a class="btn btn--primary" href="https://github.com/hossain-khan/vision.hossainkhan.com/edit/main/_data/curation.json" target="_blank" rel="noopener">Edit curation.json</a>
    </nav>
  </header>

  <main class="wrap">
    <div id="error-box" class="error-banner" hidden></div>
    <div id="stats" class="stats" aria-live="polite"></div>

    <div class="tabs" role="tablist" aria-label="Studio sections">
      <button class="tab" role="tab" id="tab-builder" aria-controls="panel-builder" aria-selected="true" data-tab="builder">Curation Builder</button>
      <button class="tab" role="tab" id="tab-catalog" aria-controls="panel-catalog" aria-selected="false" data-tab="catalog">Content Browser</button>
      <button class="tab" role="tab" id="tab-snippets" aria-controls="panel-snippets" aria-selected="false" data-tab="snippets">Snippets &amp; Endpoints</button>
    </div>

    <section id="panel-builder" class="panel" role="tabpanel" aria-labelledby="tab-builder">
      <div class="loading" id="builder-loading">Loading live API data…</div>
      <div id="builder-content" class="builder-grid" hidden>
        <div>
          <div class="card">
            <h2>
              <span>Featured Exhibition</span>
              <button type="button" class="btn btn--sm" id="btn-reset">Reset to Live</button>
            </h2>
            <div class="field">
              <label>Mode</label>
              <div class="segmented" role="group" aria-label="Featured mode">
                <button type="button" data-mode="pinned" aria-pressed="false">pinned</button>
                <button type="button" data-mode="daily_rotation" aria-pressed="false">daily_rotation</button>
                <button type="button" data-mode="newest" aria-pressed="false">newest</button>
              </div>
              <p class="hint" id="mode-hint"></p>
            </div>

            <div class="field" id="pinned-slug-field">
              <label for="pinned-slug">Pinned Item</label>
              <select id="pinned-slug"></select>
            </div>

            <div class="field-row">
              <div class="field">
                <label for="eyebrow-input">Eyebrow override (optional)</label>
                <input type="text" id="eyebrow-input" placeholder="Auto: FEATURED EXHIBITION • <year>" />
              </div>
              <div class="field">
                <label for="cta-input">CTA label</label>
                <input type="text" id="cta-input" placeholder="Enter Exhibition" />
              </div>
            </div>

            <div class="field" id="pool-section">
              <label>Featured Pool (used by <code>daily_rotation</code>)</label>
              <div id="pool-list" class="item-list"></div>
              <div class="add-row">
                <select id="pool-add-select" aria-label="Add project to featured pool"></select>
                <button type="button" class="btn" id="pool-add-btn">+ Add to Pool</button>
              </div>
              <h3>Next 7 Days (UTC Rotation Preview)</h3>
              <div id="rotation-schedule" class="schedule"></div>
            </div>
          </div>

          <div class="card">
            <h2>
              <span>Virtual Rooms Shelf</span>
              <span class="pill" id="rooms-count">0 items</span>
            </h2>
            <p class="hint" style="margin-bottom:0.65rem">Ordered list of project slugs. Empty list falls back to the next 12 newest projects. The active hero is automatically skipped so it never appears twice.</p>
            <div id="rooms-list" class="item-list"></div>
            <div class="add-row">
              <select id="room-add-select" aria-label="Add project to virtual rooms"></select>
              <button type="button" class="btn" id="room-add-btn">+ Add Room</button>
            </div>
          </div>
        </div>

        <div class="sticky-col">
          <div class="card">
            <h2>
              <span>Live Hero &amp; Focal Point</span>
              <button type="button" class="btn btn--sm" id="btn-clear-focal">Clear focal point</button>
            </h2>
            <p class="hint">Click anywhere on the hero image to set <code>focal_point</code> (normalized 0–1 crop anchor).</p>
            <div class="hero-picker" id="hero-picker" title="Click to set focal point">
              <img id="hero-img" alt="" />
              <div class="hero-dot" id="hero-dot" hidden></div>
              <div class="hero-preview-overlay">
                <div class="hero-eyebrow" id="hero-eyebrow"></div>
                <div class="hero-title" id="hero-title"></div>
                <div class="hero-meta" id="hero-meta"></div>
              </div>
            </div>
            <p class="hint" id="focal-readout" style="font-family:var(--mono); margin-top:0.5rem;"></p>
          </div>

          <div class="card">
            <h2>
              <span>Generated <code>_data/curation.json</code></span>
              <button type="button" class="btn btn--primary btn--sm" id="btn-copy-curation">Copy JSON</button>
            </h2>
            <pre class="code" id="curation-json"></pre>
            <ul class="warn-list" id="curation-warnings" hidden></ul>
            <div class="actions-bar">
              <a class="btn btn--primary" href="https://github.com/hossain-khan/vision.hossainkhan.com/edit/main/_data/curation.json" target="_blank" rel="noopener">Open in GitHub Editor</a>
              <button type="button" class="btn" id="btn-copy-home-url">Copy /api/v1/home URL</button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section id="panel-catalog" class="panel" role="tabpanel" aria-labelledby="tab-catalog" hidden>
      <div class="filters">
        <input type="search" id="search-input" placeholder="Search title, slug, camera, quote, author…" aria-label="Search content" />
        <div class="segmented" role="group" aria-label="Filter by type">
          <button type="button" data-type="all" aria-pressed="true">All</button>
          <button type="button" data-type="project" aria-pressed="false">Projects</button>
          <button type="button" data-type="post" aria-pressed="false">Journal</button>
          <button type="button" data-type="page" aria-pressed="false">Pages</button>
        </div>
        <select id="year-filter" aria-label="Filter by year">
          <option value="">All years</option>
        </select>
      </div>
      <div id="catalog-count" class="hint" style="margin-bottom:0.75rem"></div>
      <div id="catalog-grid" class="catalog-grid"></div>
    </section>

    <section id="panel-snippets" class="panel" role="tabpanel" aria-labelledby="tab-snippets" hidden>
      <div class="snippet-grid">
        <div class="card">
          <h2>Front Matter Generator</h2>
          <div class="field-row">
            <div class="field">
              <label for="fm-type">Type</label>
              <select id="fm-type">
                <option value="project">Project (_projects/)</option>
                <option value="post">Journal Post (_posts/)</option>
              </select>
            </div>
            <div class="field">
              <label for="fm-title">Title</label>
              <input type="text" id="fm-title" value="New Photo Title" />
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="fm-subtitle">Subtitle / EXIF (projects)</label>
              <input type="text" id="fm-subtitle" value="f: 1.68, t: 1/500, l: 6.9mm, Pixel 11 Pro" />
            </div>
            <div class="field">
              <label for="fm-image">Featured image path</label>
              <input type="text" id="fm-image" value="/images/front-page/your-image-1600x957.jpg" />
            </div>
          </div>
          <div class="field">
            <label><input type="checkbox" id="fm-exclude" /> Exclude from public API (<code>api_exclude: true</code>)</label>
          </div>
          <pre class="code" id="fm-output"></pre>
          <div class="actions-bar">
            <button type="button" class="btn btn--primary" id="btn-copy-fm">Copy Front Matter</button>
            <button type="button" class="btn" id="btn-copy-filename">Copy Suggested Filename</button>
          </div>
        </div>

        <div class="card">
          <h2>Gallery &amp; Privacy Snippets</h2>
          <h3>1-Column Carousel Gallery</h3>
          <pre class="code" id="snip-carousel">&lt;div class="gallery" data-columns="1"&gt;
  &lt;img src="/images/YYYY-MM/photo.jpg" alt="Descriptive alt text"&gt;
&lt;/div&gt;</pre>
          <div class="actions-bar"><button type="button" class="btn btn--sm" data-copy-el="snip-carousel">Copy Carousel</button></div>

          <h3>2-Column Grid Gallery</h3>
          <pre class="code" id="snip-grid">&lt;div class="gallery" data-columns="2"&gt;
  &lt;img src="/images/YYYY-MM/photo-1.jpg" alt="Descriptive alt text"&gt;
  &lt;img src="/images/YYYY-MM/photo-2.jpg" alt="Descriptive alt text"&gt;
&lt;/div&gt;</pre>
          <div class="actions-bar"><button type="button" class="btn btn--sm" data-copy-el="snip-grid">Copy Grid</button></div>

          <h3>Exclude Item From API</h3>
          <pre class="code" id="snip-exclude">api_exclude: true</pre>
          <div class="actions-bar"><button type="button" class="btn btn--sm" data-copy-el="snip-exclude">Copy Flag</button></div>
        </div>

        <div class="card" style="grid-column: 1 / -1;">
          <h2>Live API Endpoints</h2>
          <div id="endpoints-list" class="item-list"></div>
        </div>
      </div>
    </section>
  </main>

  <div id="toast" class="toast" role="status" aria-live="polite"></div>

  <script type="module">
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const state = {
      liveCuration: null,
      draft: null,
      projects: [],
      posts: [],
      pages: [],
      health: null,
      filterType: 'all',
      filterYear: '',
      search: '',
    };

    let toastTimer;
    function toast(msg) {
      const el = $('toast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }

    async function copyText(text, label = 'Copied') {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      toast(label + '!');
    }

    function dayOfYearUtc(date) {
      const start = Date.UTC(date.getUTCFullYear(), 0, 0);
      const day = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
      return Math.floor((day - start) / 86400000);
    }

    function bySlug(slug, type = 'project') {
      const list = type === 'post' ? state.posts : state.projects;
      return list.find((item) => item.slug === slug) || null;
    }

    function thumbOf(item) {
      return item?.featured_image?.variants?.webp_800 || item?.featured_image?.url || '';
    }

    function resolveActiveHero(draft, date = new Date()) {
      const mode = draft.featured.mode || 'newest';
      if (mode === 'pinned') {
        const preferred = bySlug(draft.featured.slug, draft.featured.type || 'project');
        return preferred || state.projects[0] || null;
      }
      if (mode === 'daily_rotation') {
        const valid = draft.featured_pool.map((s) => bySlug(s, 'project')).filter(Boolean);
        if (valid.length > 0) return valid[dayOfYearUtc(date) % valid.length];
        return state.projects[0] || null;
      }
      return state.projects[0] || null;
    }

    function cloneDraft(src) {
      return {
        featured: {
          mode: src?.featured?.mode || 'newest',
          slug: src?.featured?.slug ?? null,
          type: src?.featured?.type === 'post' ? 'post' : 'project',
          eyebrow: src?.featured?.eyebrow ?? null,
          cta_label: src?.featured?.cta_label || 'Enter Exhibition',
          focal_point: src?.featured?.focal_point ? { x: src.featured.focal_point.x, y: src.featured.focal_point.y } : null,
        },
        featured_pool: Array.isArray(src?.featured_pool) ? [...src.featured_pool] : [],
        virtual_rooms: Array.isArray(src?.virtual_rooms) ? [...src.virtual_rooms] : [],
      };
    }

    function renderStats() {
      const counts = state.health?.counts || {};
      const commit = (state.health?.source_commit || '').slice(0, 7) || 'local';
      $('stats').innerHTML = [
        '<span class="pill pill--ok">● API Online</span>',
        '<span class="pill">' + esc(counts.projects ?? state.projects.length) + ' Projects</span>',
        '<span class="pill">' + esc(counts.posts ?? state.posts.length) + ' Journal Posts</span>',
        '<span class="pill">' + esc(counts.pages ?? state.pages.length) + ' Pages</span>',
        '<span class="pill">' + esc(counts.excluded ?? 0) + ' Excluded</span>',
        '<span class="pill pill--accent">commit ' + esc(commit) + '</span>',
      ].join('');
    }

    function renderBuilder() {
      const d = state.draft;
      const mode = d.featured.mode;
      document.querySelectorAll('[data-mode]').forEach((btn) => {
        btn.setAttribute('aria-pressed', btn.dataset.mode === mode ? 'true' : 'false');
      });

      const hints = {
        pinned: 'Always shows the selected pinned item. featured_pool is ignored in this mode.',
        daily_rotation: 'Rotates automatically through featured_pool by UTC day of year (no redeploy needed).',
        newest: 'Always features the newest project automatically.',
      };
      $('mode-hint').textContent = hints[mode] || '';
      $('pinned-slug-field').hidden = mode !== 'pinned';
      $('pool-section').hidden = mode !== 'daily_rotation';

      // Pinned selector
      const pinnedSel = $('pinned-slug');
      const itemsForPin = d.featured.type === 'post' ? state.posts : state.projects;
      pinnedSel.innerHTML = itemsForPin
        .map((p) => '<option value="' + esc(p.slug) + '">' + esc(p.title) + ' (' + esc(p.year || '?') + ' — ' + esc(p.slug) + ')</option>')
        .join('');
      if (d.featured.slug && itemsForPin.some((p) => p.slug === d.featured.slug)) {
        pinnedSel.value = d.featured.slug;
      }

      $('eyebrow-input').value = d.featured.eyebrow ?? '';
      $('cta-input').value = d.featured.cta_label ?? '';

      // Active hero preview
      const activeHero = resolveActiveHero(d);
      const eyebrow = (d.featured.eyebrow && d.featured.eyebrow.trim())
        ? d.featured.eyebrow.trim()
        : (activeHero?.year ? 'FEATURED EXHIBITION • ' + activeHero.year : 'FEATURED EXHIBITION');
      const fp = d.featured.focal_point;
      const heroImg = $('hero-img');
      heroImg.src = activeHero ? (activeHero.featured_image?.variants?.webp_1600 || activeHero.featured_image?.url || '') : '';
      heroImg.alt = activeHero?.title || '';
      heroImg.style.objectPosition = fp ? (fp.x * 100).toFixed(1) + '% ' + (fp.y * 100).toFixed(1) + '%' : '50% 50%';
      const dot = $('hero-dot');
      if (fp) {
        dot.hidden = false;
        dot.style.left = (fp.x * 100).toFixed(1) + '%';
        dot.style.top = (fp.y * 100).toFixed(1) + '%';
        $('focal-readout').textContent = 'focal_point: { "x": ' + fp.x + ', "y": ' + fp.y + ' }';
      } else {
        dot.hidden = true;
        $('focal-readout').textContent = 'focal_point: null (default centered crop)';
      }
      $('hero-eyebrow').textContent = eyebrow;
      $('hero-title').textContent = activeHero?.title || 'None';
      $('hero-meta').textContent = activeHero?.exif?.raw || activeHero?.date?.slice(0, 10) || '';

      // Featured pool list
      const poolList = $('pool-list');
      poolList.innerHTML = d.featured_pool.length
        ? d.featured_pool.map((slug, idx) => {
            const p = bySlug(slug, 'project');
            return '<div class="list-row">'
              + '<img src="' + esc(thumbOf(p)) + '" alt="" />'
              + '<div><div class="list-row-title">' + esc(p ? p.title : '⚠ Missing: ' + slug) + '</div><div class="list-row-sub">' + esc(slug) + '</div></div>'
              + '<div class="list-row-actions">'
              + '<button type="button" class="btn btn--sm" data-pool-move="-1" data-idx="' + idx + '"' + (idx === 0 ? ' disabled' : '') + '>↑</button>'
              + '<button type="button" class="btn btn--sm" data-pool-move="1" data-idx="' + idx + '"' + (idx === d.featured_pool.length - 1 ? ' disabled' : '') + '>↓</button>'
              + '<button type="button" class="btn btn--sm btn--danger" data-pool-rm="' + idx + '">✕</button>'
              + '</div></div>';
          }).join('')
        : '<div class="hint">Pool is empty — falls back to newest project.</div>';

      const poolAvail = state.projects.filter((p) => !d.featured_pool.includes(p.slug));
      $('pool-add-select').innerHTML = poolAvail.length
        ? poolAvail.map((p) => '<option value="' + esc(p.slug) + '">' + esc(p.title) + ' (' + esc(p.slug) + ')</option>').join('')
        : '<option value="">All projects already in pool</option>';
      $('pool-add-btn').disabled = poolAvail.length === 0;

      // 7-day UTC rotation preview
      const validPool = d.featured_pool.map((s) => bySlug(s, 'project')).filter(Boolean);
      const sched = [];
      for (let i = 0; i < 7; i++) {
        const dt = new Date(Date.now() + i * 86400000);
        const pick = validPool.length ? validPool[dayOfYearUtc(dt) % validPool.length] : state.projects[0];
        const label = i === 0 ? 'Today (UTC)' : (i === 1 ? 'Tomorrow' : dt.toISOString().slice(0, 10));
        sched.push(
          '<div class="sched-day' + (i === 0 ? ' sched-day--today' : '') + '">'
          + '<div class="sched-date">' + esc(label) + '</div>'
          + '<div><strong>' + esc(pick?.title || '—') + '</strong></div>'
          + '<div class="sched-slug">' + esc(pick?.slug || '') + '</div></div>'
        );
      }
      $('rotation-schedule').innerHTML = sched.join('');

      // Virtual rooms list
      $('rooms-count').textContent = d.virtual_rooms.length + ' items';
      $('rooms-list').innerHTML = d.virtual_rooms.length
        ? d.virtual_rooms.map((slug, idx) => {
            const p = bySlug(slug, 'project');
            const isHeroToday = activeHero && activeHero.slug === slug;
            return '<div class="list-row">'
              + '<img src="' + esc(thumbOf(p)) + '" alt="" />'
              + '<div><div class="list-row-title">' + esc(p ? p.title : '⚠ Missing: ' + slug)
              + (isHeroToday ? ' <span class="pill pill--warn">Hidden today (active hero)</span>' : '')
              + '</div><div class="list-row-sub">' + esc(slug) + '</div></div>'
              + '<div class="list-row-actions">'
              + '<button type="button" class="btn btn--sm" data-room-move="-1" data-idx="' + idx + '"' + (idx === 0 ? ' disabled' : '') + '>↑</button>'
              + '<button type="button" class="btn btn--sm" data-room-move="1" data-idx="' + idx + '"' + (idx === d.virtual_rooms.length - 1 ? ' disabled' : '') + '>↓</button>'
              + '<button type="button" class="btn btn--sm btn--danger" data-room-rm="' + idx + '">✕</button>'
              + '</div></div>';
          }).join('')
        : '<div class="hint">Empty — falls back to the next 12 newest projects after featured.</div>';

      const roomAvail = state.projects.filter((p) => !d.virtual_rooms.includes(p.slug));
      $('room-add-select').innerHTML = roomAvail.length
        ? roomAvail.map((p) => '<option value="' + esc(p.slug) + '">' + esc(p.title) + ' (' + esc(p.slug) + ')</option>').join('')
        : '<option value="">All projects already in rooms</option>';
      $('room-add-btn').disabled = roomAvail.length === 0;

      // Generated JSON & warnings
      const output = {
        featured: {
          mode: d.featured.mode,
          slug: d.featured.mode === 'pinned' ? d.featured.slug : null,
          type: d.featured.type,
          eyebrow: (d.featured.eyebrow && d.featured.eyebrow.trim()) ? d.featured.eyebrow.trim() : null,
          cta_label: (d.featured.cta_label && d.featured.cta_label.trim()) ? d.featured.cta_label.trim() : 'Enter Exhibition',
          focal_point: d.featured.focal_point,
        },
        featured_pool: d.featured_pool,
        virtual_rooms: d.virtual_rooms,
      };
      $('curation-json').textContent = JSON.stringify(output, null, 2);

      const warnings = [];
      if (d.featured.mode === 'daily_rotation' && validPool.length === 0) {
        warnings.push('featured_pool has no valid project slugs; API will fall back to the newest project.');
      }
      if (d.featured.mode === 'pinned' && !bySlug(d.featured.slug, d.featured.type)) {
        warnings.push('Pinned slug "' + (d.featured.slug || '') + '" was not found; API will fall back to newest project.');
      }
      d.virtual_rooms.forEach((slug) => {
        if (!bySlug(slug, 'project')) warnings.push('virtual_rooms slug "' + slug + '" does not exist and will be skipped.');
      });
      const warnEl = $('curation-warnings');
      if (warnings.length) {
        warnEl.hidden = false;
        warnEl.innerHTML = warnings.map((w) => '<li>' + esc(w) + '</li>').join('');
      } else {
        warnEl.hidden = true;
        warnEl.innerHTML = '';
      }
    }

    function renderCatalog() {
      const q = state.search.trim().toLowerCase();
      const all = [...state.projects, ...state.posts, ...state.pages];
      const activeHero = resolveActiveHero(state.draft);

      const filtered = all.filter((item) => {
        if (state.filterType !== 'all' && item.type !== state.filterType) return false;
        if (state.filterYear && String(item.year) !== state.filterYear) return false;
        if (q) {
          const hay = [item.title, item.slug, item.id, item.exif?.camera, item.exif?.raw, item.quote?.author, item.excerpt].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      $('catalog-count').textContent = 'Showing ' + filtered.length + ' of ' + all.length + ' items';
      $('catalog-grid').innerHTML = filtered.map((item) => {
        const thumb = thumbOf(item);
        const isHero = activeHero && activeHero.id === item.id;
        const inPool = state.draft.featured_pool.includes(item.slug);
        const inRooms = state.draft.virtual_rooms.includes(item.slug);
        const metaBits = [
          item.date ? item.date.slice(0, 10) : 'Static page',
          item.exif?.camera || null,
          item.galleries?.length ? item.galleries.reduce((n, g) => n + g.images.length, 0) + ' gallery' : null,
          item.quote ? 'has quote' : null,
        ].filter(Boolean);

        const apiUrl = location.origin + '/api/v1/' + (item.type === 'project' ? 'projects' : item.type === 'post' ? 'posts' : 'pages') + '/' + item.slug;

        return '<article class="item-card">'
          + (thumb ? '<img class="item-thumb" loading="lazy" src="' + esc(thumb) + '" alt="' + esc(item.title) + '" />' : '<div class="item-thumb"></div>')
          + '<div class="item-body">'
          + '<div class="item-badges">'
          + '<span class="pill">' + esc(item.type) + '</span>'
          + (isHero ? '<span class="pill pill--accent">Active Hero</span>' : '')
          + (inPool ? '<span class="pill pill--ok">In Pool</span>' : '')
          + (inRooms ? '<span class="pill pill--warn">In Rooms</span>' : '')
          + '</div>'
          + '<h3 class="item-title">' + esc(item.title) + '</h3>'
          + '<div class="item-meta">' + esc(metaBits.join(' • ')) + '</div>'
          + '<div class="slug-box" title="' + esc(item.id) + '">' + esc(item.slug) + '</div>'
          + '<div class="copy-grid">'
          + '<button type="button" class="btn btn--sm" data-copy="' + esc(item.slug) + '" data-label="Copied slug">Copy slug</button>'
          + '<button type="button" class="btn btn--sm" data-copy="' + esc(item.id) + '" data-label="Copied id">Copy id</button>'
          + '<button type="button" class="btn btn--sm" data-copy="' + esc(item.url) + '" data-label="Copied site URL">Site URL</button>'
          + '<button type="button" class="btn btn--sm" data-copy="' + esc(apiUrl) + '" data-label="Copied API URL">API URL</button>'
          + (item.type === 'project' ? '<button type="button" class="btn btn--sm" data-copy-photos="' + esc(item.slug) + '">photos.json</button>' : '')
          + (item.type === 'project' ? '<button type="button" class="btn btn--sm" data-toggle-pool="' + esc(item.slug) + '">' + (inPool ? '− Pool' : '+ Pool') + '</button>' : '')
          + (item.type === 'project' ? '<button type="button" class="btn btn--sm" data-toggle-room="' + esc(item.slug) + '">' + (inRooms ? '− Room' : '+ Room') + '</button>' : '')
          + '</div></div></article>';
      }).join('');
    }

    function renderFrontMatter() {
      const type = $('fm-type').value;
      const title = $('fm-title').value.trim() || 'Untitled';
      const subtitle = $('fm-subtitle').value.trim();
      const image = $('fm-image').value.trim();
      const exclude = $('fm-exclude').checked;
      const now = new Date();
      const dateStr = now.toISOString().slice(0, 10) + ' ' + now.toISOString().slice(11, 19);
      const lines = ['---', "title: '" + title.replace(/'/g, "''") + "'"];
      if (type === 'project' && subtitle) lines.push("subtitle: '" + subtitle.replace(/'/g, "''") + "'");
      lines.push('date: ' + dateStr);
      if (image) lines.push("featured_image: '" + image + "'");
      if (exclude) lines.push('api_exclude: true');
      lines.push('---');
      $('fm-output').textContent = lines.join('\\n');
    }

    function renderEndpoints() {
      const endpoints = [
        ['/api/v1/home', 'Curated hero, virtual rooms, and top 6 recent posts'],
        ['/api/v1/curation', 'Raw _data/curation.json config + resolved metadata'],
        ['/api/v1/site', 'Site metadata, socials, and lightweight featured pointer'],
        ['/api/v1/projects', 'Paginated projects with EXIF, quote, galleries & is_featured'],
        ['/api/v1/posts', 'Paginated journal posts with EXIF, quote & galleries'],
        ['/api/v1/pages', 'Static pages (about, contact, thanks)'],
        ['/api/v1/search?q=lighthouse', 'Cross-collection search'],
        ['/api/v1/feed.xml', 'RSS 2.0 feed of featured photography (?type=project|post|all)'],
        ['/api/v1/feed.json', 'JSON Feed 1.1 with full-res image attachments & EXIF (?type=project|post|all)'],
        ['/api/v1/health', 'Liveness check & snapshot counts'],
        ['/api/v1/openapi.json', 'OpenAPI 3.1 specification'],
        ['/docs', 'Interactive Scalar OpenAPI client'],
      ];
      $('endpoints-list').innerHTML = endpoints.map(([path, desc]) => {
        const full = location.origin + path;
        return '<div class="list-row" style="grid-template-columns: minmax(0,1fr) auto;">'
          + '<div><div class="list-row-title" style="font-family:var(--mono)">' + esc(path) + '</div><div class="hint" style="margin:0">' + esc(desc) + '</div></div>'
          + '<div class="list-row-actions">'
          + '<a class="btn btn--sm" href="' + esc(path) + '" target="_blank" rel="noopener">Open</a>'
          + '<button type="button" class="btn btn--sm" data-copy="' + esc(full) + '" data-label="Copied URL">Copy</button>'
          + '</div></div>';
      }).join('');
    }

    // Event wiring
    document.querySelectorAll('.tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-selected', t === tab ? 'true' : 'false'));
        document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== 'panel-' + tab.dataset.tab; });
      });
    });

    document.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.draft.featured.mode = btn.dataset.mode;
        if (btn.dataset.mode === 'pinned' && !state.draft.featured.slug && state.projects[0]) {
          state.draft.featured.slug = state.projects[0].slug;
        }
        renderBuilder();
        renderCatalog();
      });
    });

    $('pinned-slug').addEventListener('change', (e) => { state.draft.featured.slug = e.target.value; renderBuilder(); renderCatalog(); });
    $('eyebrow-input').addEventListener('input', (e) => { state.draft.featured.eyebrow = e.target.value || null; renderBuilder(); });
    $('cta-input').addEventListener('input', (e) => { state.draft.featured.cta_label = e.target.value; renderBuilder(); });
    $('btn-clear-focal').addEventListener('click', () => { state.draft.featured.focal_point = null; renderBuilder(); });
    $('btn-reset').addEventListener('click', () => { state.draft = cloneDraft(state.liveCuration); renderBuilder(); renderCatalog(); toast('Reset to live curation'); });

    $('hero-picker').addEventListener('click', (e) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, Number(((e.clientX - rect.left) / rect.width).toFixed(2))));
      const y = Math.max(0, Math.min(1, Number(((e.clientY - rect.top) / rect.height).toFixed(2))));
      state.draft.featured.focal_point = { x, y };
      renderBuilder();
      toast('Focal point set to ' + x + ', ' + y);
    });

    $('pool-add-btn').addEventListener('click', () => {
      const slug = $('pool-add-select').value;
      if (slug && !state.draft.featured_pool.includes(slug)) {
        state.draft.featured_pool.push(slug);
        renderBuilder();
        renderCatalog();
      }
    });

    $('room-add-btn').addEventListener('click', () => {
      const slug = $('room-add-select').value;
      if (slug && !state.draft.virtual_rooms.includes(slug)) {
        state.draft.virtual_rooms.push(slug);
        renderBuilder();
        renderCatalog();
      }
    });

    $('btn-copy-curation').addEventListener('click', () => copyText($('curation-json').textContent, 'Copied curation.json'));
    $('btn-copy-home-url').addEventListener('click', () => copyText(location.origin + '/api/v1/home', 'Copied /api/v1/home URL'));

    $('search-input').addEventListener('input', (e) => { state.search = e.target.value; renderCatalog(); });
    $('year-filter').addEventListener('change', (e) => { state.filterYear = e.target.value; renderCatalog(); });
    document.querySelectorAll('[data-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filterType = btn.dataset.type;
        document.querySelectorAll('[data-type]').forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
        renderCatalog();
      });
    });

    ['fm-type', 'fm-title', 'fm-subtitle', 'fm-image', 'fm-exclude'].forEach((id) => {
      $(id).addEventListener('input', renderFrontMatter);
      $(id).addEventListener('change', renderFrontMatter);
    });
    $('btn-copy-fm').addEventListener('click', () => copyText($('fm-output').textContent, 'Copied front matter'));
    $('btn-copy-filename').addEventListener('click', () => {
      const type = $('fm-type').value;
      const slug = ($('fm-title').value.trim() || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'untitled';
      const dir = type === 'project' ? '_projects' : '_posts';
      copyText(dir + '/' + new Date().toISOString().slice(0, 10) + '-' + slug + '.md', 'Copied filename');
    });

    document.body.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.copy !== undefined) {
        copyText(btn.dataset.copy, btn.dataset.label || 'Copied');
      } else if (btn.dataset.copyEl) {
        copyText($(btn.dataset.copyEl).textContent, 'Copied snippet');
      } else if (btn.dataset.poolRm !== undefined) {
        state.draft.featured_pool.splice(Number(btn.dataset.poolRm), 1);
        renderBuilder(); renderCatalog();
      } else if (btn.dataset.poolMove !== undefined) {
        const idx = Number(btn.dataset.idx);
        const next = idx + Number(btn.dataset.poolMove);
        const arr = state.draft.featured_pool;
        if (next >= 0 && next < arr.length) { [arr[idx], arr[next]] = [arr[next], arr[idx]]; renderBuilder(); }
      } else if (btn.dataset.roomRm !== undefined) {
        state.draft.virtual_rooms.splice(Number(btn.dataset.roomRm), 1);
        renderBuilder(); renderCatalog();
      } else if (btn.dataset.roomMove !== undefined) {
        const idx = Number(btn.dataset.idx);
        const next = idx + Number(btn.dataset.roomMove);
        const arr = state.draft.virtual_rooms;
        if (next >= 0 && next < arr.length) { [arr[idx], arr[next]] = [arr[next], arr[idx]]; renderBuilder(); }
      } else if (btn.dataset.togglePool) {
        const slug = btn.dataset.togglePool;
        const i = state.draft.featured_pool.indexOf(slug);
        if (i >= 0) { state.draft.featured_pool.splice(i, 1); toast('Removed from pool'); }
        else { state.draft.featured_pool.push(slug); toast('Added to pool'); }
        renderBuilder(); renderCatalog();
      } else if (btn.dataset.toggleRoom) {
        const slug = btn.dataset.toggleRoom;
        const i = state.draft.virtual_rooms.indexOf(slug);
        if (i >= 0) { state.draft.virtual_rooms.splice(i, 1); toast('Removed from rooms'); }
        else { state.draft.virtual_rooms.push(slug); toast('Added to rooms'); }
        renderBuilder(); renderCatalog();
      } else if (btn.dataset.copyPhotos) {
        const p = bySlug(btn.dataset.copyPhotos, 'project');
        if (p) {
          const entry = {
            title: p.title,
            subtitle: p.subtitle || '',
            date: p.date ? p.date.replace('T', ' ').replace(/Z$/, '') : '',
            web_uri: p.url,
            image_src: p.featured_image?.url || '',
            raw_src: p.images?.[0]?.url || p.featured_image?.url || '',
          };
          copyText(JSON.stringify(entry, null, 2), 'Copied photos.json entry');
        }
      }
    });

    async function init() {
      renderFrontMatter();
      renderEndpoints();
      try {
        const [health, curationRes, projects, posts, pages] = await Promise.all([
          fetch('/api/v1/health').then((r) => r.json()),
          fetch('/api/v1/curation').then((r) => r.json()),
          fetch('/api/v1/projects?limit=100').then((r) => r.json()),
          fetch('/api/v1/posts?limit=100').then((r) => r.json()),
          fetch('/api/v1/pages?limit=100').then((r) => r.json()),
        ]);
        state.health = health;
        state.liveCuration = curationRes.curation;
        state.draft = cloneDraft(curationRes.curation);
        state.projects = projects.items || [];
        state.posts = posts.items || [];
        state.pages = pages.items || [];

        const years = [...new Set([...state.projects, ...state.posts].map((i) => i.year).filter(Boolean))].sort((a, b) => b - a);
        $('year-filter').innerHTML = '<option value="">All years</option>' + years.map((y) => '<option value="' + y + '">' + y + '</option>').join('');

        renderStats();
        renderBuilder();
        renderCatalog();
        $('builder-loading').hidden = true;
        $('builder-content').hidden = false;
      } catch (err) {
        $('builder-loading').hidden = true;
        const box = $('error-box');
        box.hidden = false;
        box.textContent = 'Failed to load live API data: ' + (err?.message || err);
      }
    }

    init();
  </script>
</body>
</html>`;
}
