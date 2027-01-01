/**
 * H.K. Vision — Cloudflare Worker API (v1)
 *
 * Serves the build-time content snapshot (`./generated/content.json`) with
 * runtime filtering, full-text search, sorting, pagination, CORS, and ETags.
 */
import snapshot from './generated/content.json' with { type: 'json' };
import openapi from '../openapi.json' with { type: 'json' };
import { resolveCuration } from './curation.js';
import { renderStudioHtml } from './studio.js';
import { buildJsonFeed, buildRssXml } from './feeds.js';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, If-None-Match',
  'Access-Control-Expose-Headers': 'ETag',
};

function publicItem(item) {
  // Strip the internal search index field from API responses.
  const { search_text: _searchText, ...rest } = item;
  return rest;
}

function publicProjectItem(item, featuredId) {
  return {
    ...publicItem(item),
    is_featured: Boolean(featuredId && item.id === featuredId),
  };
}

function buildEtag(body, activeSnapshot = snapshot) {
  // Fast deterministic FNV-1a 32-bit hash for weak ETag generation.
  let hash = 0x811c9dc5;
  for (let i = 0; i < body.length; i += 1) {
    hash ^= body.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const tag = (hash >>> 0).toString(16).padStart(8, '0');
  const commit = activeSnapshot.meta?.source_commit || 'local';
  return `W/"${commit}-${tag}"`;
}

function jsonResponse(data, request, env = {}, status = 200, activeSnapshot = snapshot, contentType = 'application/json; charset=utf-8') {
  const maxAge = Number(env.CACHE_MAX_AGE ?? 300);
  const swr = Number(env.CACHE_STALE_WHILE_REVALIDATE ?? 86400);
  const body = JSON.stringify(data);
  const etag = buildEtag(body, activeSnapshot);

  const headers = {
    'Content-Type': contentType,
    'Cache-Control':
      status === 200 ? `public, max-age=${maxAge}, stale-while-revalidate=${swr}` : 'no-store',
    ETag: etag,
    'X-API-Version': activeSnapshot.meta?.api_version || 'v1',
    ...CORS_HEADERS,
  };

  if (status === 200 && request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers });
  }

  return new Response(request.method === 'HEAD' ? null : body, { status, headers });
}

function xmlResponse(xml, request, env = {}, activeSnapshot = snapshot) {
  const maxAge = Number(env.CACHE_MAX_AGE ?? 300);
  const swr = Number(env.CACHE_STALE_WHILE_REVALIDATE ?? 86400);
  const etag = buildEtag(xml, activeSnapshot);

  const headers = {
    'Content-Type': 'application/rss+xml; charset=utf-8',
    'Cache-Control': `public, max-age=${maxAge}, stale-while-revalidate=${swr}`,
    ETag: etag,
    'X-API-Version': activeSnapshot.meta?.api_version || 'v1',
    ...CORS_HEADERS,
  };

  if (request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers });
  }

  return new Response(request.method === 'HEAD' ? null : xml, { status: 200, headers });
}

function errorResponse(status, code, message, request, env) {
  return jsonResponse({ error: { code, message } }, request, env, status);
}

function parsePositiveInt(raw, fallback, max = Number.MAX_SAFE_INTEGER) {
  if (raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(max, Math.floor(n));
}

function filterItems(items, params) {
  const q = (params.get('q') || '').trim().toLowerCase();
  const typeFilter = (params.get('type') || '').trim().toLowerCase();
  const yearParam = params.get('year');
  const year = yearParam && /^\d{4}$/.test(yearParam) ? Number(yearParam) : null;
  const from = (params.get('from') || '').trim();
  const to = (params.get('to') || '').trim();
  const camera = (params.get('camera') || '').trim().toLowerCase();
  const lens = (params.get('lens') || '').trim().toLowerCase();

  const terms = q ? q.split(/\s+/).filter(Boolean) : [];

  return items.filter((item) => {
    if (typeFilter && item.type !== typeFilter) return false;
    if (year !== null && item.year !== year) return false;

    if (from && (!item.date || item.date.slice(0, from.length) < from)) return false;
    if (to && (!item.date || item.date.slice(0, to.length) > to)) return false;

    if (camera) {
      const camText = (item.exif?.camera || '').toLowerCase();
      if (!camText.includes(camera)) return false;
    }

    if (lens) {
      const lensText = `${item.exif?.focal_length || ''} ${item.exif?.raw || ''}`.toLowerCase();
      if (!lensText.includes(lens)) return false;
    }

    if (terms.length > 0) {
      const haystack = item.search_text || `${item.title} ${item.excerpt} ${item.body_markdown}`.toLowerCase();
      for (const term of terms) {
        if (!haystack.includes(term)) return false;
      }
    }

    return true;
  });
}

function sortItems(items, sortParam, defaultSort = 'newest') {
  const mode = (sortParam || defaultSort).toLowerCase();
  const copy = [...items];

  if (mode === 'oldest') {
    copy.sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.slug.localeCompare(b.slug));
  } else if (mode === 'title') {
    copy.sort((a, b) => a.title.localeCompare(b.title));
  } else {
    // newest
    copy.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.slug.localeCompare(b.slug));
  }
  return copy;
}

function buildPageUrl(url, nextPage) {
  const copy = new URL(url.toString());
  copy.searchParams.set('page', String(nextPage));
  return copy.pathname + copy.search;
}

function paginateResponse(
  items,
  url,
  request,
  env,
  defaultSort = 'newest',
  activeSnapshot = snapshot,
  transformItem = publicItem
) {
  const page = parsePositiveInt(url.searchParams.get('page'), 1);
  const limit = parsePositiveInt(url.searchParams.get('limit'), DEFAULT_LIMIT, MAX_LIMIT);

  const filtered = filterItems(items, url.searchParams);
  const sorted = sortItems(filtered, url.searchParams.get('sort'), defaultSort);

  const total = sorted.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  const start = (page - 1) * limit;
  const slice = sorted.slice(start, start + limit).map(transformItem);

  return jsonResponse(
    {
      meta: {
        api_version: activeSnapshot.meta.api_version,
        generated_at: activeSnapshot.meta.generated_at,
        source_commit: activeSnapshot.meta.source_commit,
      },
      pagination: {
        page,
        limit,
        total,
        total_pages: totalPages,
        next: totalPages > 0 && page < totalPages ? buildPageUrl(url, page + 1) : null,
        prev: page > 1 && totalPages > 0 ? buildPageUrl(url, Math.min(page - 1, totalPages)) : null,
      },
      items: slice,
    },
    request,
    env,
    200,
    activeSnapshot
  );
}

function scalarDocsResponse(request, activeSnapshot = snapshot) {
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${activeSnapshot.site.title} API Reference</title>
  </head>
  <body>
    <script id="api-reference" data-url="/api/v1/openapi.json"></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>`;

  return new Response(request.method === 'HEAD' ? null : html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      ...CORS_HEADERS,
    },
  });
}

function studioPageResponse(request, activeSnapshot = snapshot) {
  const html = renderStudioHtml(activeSnapshot.site?.title || 'H.K. Vision');
  return new Response(request.method === 'HEAD' ? null : html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Robots-Tag': 'noindex, nofollow',
      ...CORS_HEADERS,
    },
  });
}

export function handleRequest(request, env = {}, activeSnapshot = snapshot, now = new Date()) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return errorResponse(405, 'method_not_allowed', 'Only GET, HEAD, and OPTIONS are supported.', request, env);
  }

  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const curation = resolveCuration(
    activeSnapshot.curation,
    activeSnapshot.projects,
    activeSnapshot.posts,
    now
  );

  // Root discovery endpoint
  if (pathname === '/' || pathname === '/api' || pathname === '/api/v1') {
    return jsonResponse(
      {
        name: `${activeSnapshot.site.title} API`,
        version: activeSnapshot.meta.api_version,
        endpoints: {
          studio: '/studio',
          docs: '/api/v1/docs',
          health: '/api/v1/health',
          site: '/api/v1/site',
          home: '/api/v1/home',
          curation: '/api/v1/curation',
          projects: '/api/v1/projects',
          posts: '/api/v1/posts',
          pages: '/api/v1/pages',
          search: '/api/v1/search',
          feed_xml: '/api/v1/feed.xml',
          feed_json: '/api/v1/feed.json',
          openapi: '/api/v1/openapi.json',
        },
        legacy_photos_feed: activeSnapshot.site.legacy_photos_feed,
      },
      request,
      env,
      200,
      activeSnapshot
    );
  }

  if (pathname === '/api/v1/health') {
    return jsonResponse(
      {
        status: 'ok',
        api_version: activeSnapshot.meta.api_version,
        schema_version: activeSnapshot.meta.schema_version,
        generated_at: activeSnapshot.meta.generated_at,
        source_commit: activeSnapshot.meta.source_commit,
        counts: activeSnapshot.meta.counts,
      },
      request,
      env,
      200,
      activeSnapshot
    );
  }

  if (pathname === '/api/v1/site') {
    return jsonResponse(
      {
        meta: activeSnapshot.meta,
        site: {
          ...activeSnapshot.site,
          featured: curation.site_featured,
        },
      },
      request,
      env,
      200,
      activeSnapshot
    );
  }

  if (pathname === '/api/v1/home') {
    const featuredItem = curation.featured_item
      ? curation.featured_item.type === 'project'
        ? publicProjectItem(curation.featured_item, curation.featured_id)
        : publicItem(curation.featured_item)
      : null;

    return jsonResponse(
      {
        meta: {
          schema_version: activeSnapshot.meta.schema_version,
          api_version: activeSnapshot.meta.api_version,
          generated_at: activeSnapshot.meta.generated_at,
        },
        featured: {
          mode: curation.mode,
          eyebrow: curation.eyebrow,
          cta_label: curation.cta_label,
          focal_point: curation.focal_point,
          item: featuredItem,
        },
        virtual_rooms: curation.virtual_rooms.map((item) =>
          publicProjectItem(item, curation.featured_id)
        ),
        recent_posts: curation.recent_posts.map(publicItem),
      },
      request,
      env,
      200,
      activeSnapshot
    );
  }

  if (pathname === '/api/v1/curation') {
    return jsonResponse(
      {
        meta: {
          schema_version: activeSnapshot.meta.schema_version,
          api_version: activeSnapshot.meta.api_version,
          generated_at: activeSnapshot.meta.generated_at,
        },
        curation: activeSnapshot.curation,
        resolved: {
          mode: curation.mode,
          eyebrow: curation.eyebrow,
          cta_label: curation.cta_label,
          focal_point: curation.focal_point,
          featured_id: curation.featured_id,
          featured_slug: curation.featured_item?.slug || null,
          virtual_rooms_slugs: curation.virtual_rooms.map((item) => item.slug),
        },
      },
      request,
      env,
      200,
      activeSnapshot
    );
  }

  if (pathname === '/api/v1/feed.xml' || pathname === '/feed.xml') {
    const xml = buildRssXml(activeSnapshot, url.origin, url.searchParams.get('type'));
    return xmlResponse(xml, request, env, activeSnapshot);
  }

  if (pathname === '/api/v1/feed.json' || pathname === '/feed.json') {
    const feed = buildJsonFeed(activeSnapshot, url.origin, url.searchParams.get('type'));
    return jsonResponse(feed, request, env, 200, activeSnapshot, 'application/feed+json; charset=utf-8');
  }

  if (pathname === '/studio' || pathname === '/curator') {
    return studioPageResponse(request, activeSnapshot);
  }

  if (pathname === '/docs' || pathname === '/api/v1/docs') {
    return scalarDocsResponse(request, activeSnapshot);
  }

  if (pathname === '/api/v1/openapi.json') {
    return jsonResponse(
      {
        ...openapi,
        servers: [{ url: url.origin, description: 'Current API host' }],
      },
      request,
      env,
      200,
      activeSnapshot
    );
  }

  if (pathname === '/api/v1/projects') {
    return paginateResponse(
      activeSnapshot.projects,
      url,
      request,
      env,
      'newest',
      activeSnapshot,
      (item) => publicProjectItem(item, curation.featured_id)
    );
  }
  if (pathname.startsWith('/api/v1/projects/')) {
    const slug = decodeURIComponent(pathname.slice('/api/v1/projects/'.length));
    const item = activeSnapshot.projects.find((p) => p.slug === slug);
    if (!item) return errorResponse(404, 'not_found', `Project "${slug}" not found.`, request, env);
    return jsonResponse(
      { data: publicProjectItem(item, curation.featured_id) },
      request,
      env,
      200,
      activeSnapshot
    );
  }

  if (pathname === '/api/v1/posts') {
    return paginateResponse(activeSnapshot.posts, url, request, env, 'newest', activeSnapshot);
  }
  if (pathname.startsWith('/api/v1/posts/')) {
    const slug = decodeURIComponent(pathname.slice('/api/v1/posts/'.length));
    const item = activeSnapshot.posts.find((p) => p.slug === slug);
    if (!item) return errorResponse(404, 'not_found', `Post "${slug}" not found.`, request, env);
    return jsonResponse({ data: publicItem(item) }, request, env, 200, activeSnapshot);
  }

  if (pathname === '/api/v1/pages') {
    return paginateResponse(activeSnapshot.pages, url, request, env, 'title', activeSnapshot);
  }
  if (pathname.startsWith('/api/v1/pages/')) {
    const slug = decodeURIComponent(pathname.slice('/api/v1/pages/'.length));
    const item = activeSnapshot.pages.find((p) => p.slug === slug);
    if (!item) return errorResponse(404, 'not_found', `Page "${slug}" not found.`, request, env);
    return jsonResponse({ data: publicItem(item) }, request, env, 200, activeSnapshot);
  }

  if (pathname === '/api/v1/search') {
    const allItems = [
      ...activeSnapshot.projects,
      ...activeSnapshot.posts,
      ...activeSnapshot.pages,
    ];
    return paginateResponse(
      allItems,
      url,
      request,
      env,
      'newest',
      activeSnapshot,
      (item) => (item.type === 'project' ? publicProjectItem(item, curation.featured_id) : publicItem(item))
    );
  }

  return errorResponse(404, 'not_found', `Unknown route "${pathname}".`, request, env);
}

export default {
  async fetch(request, env) {
    return handleRequest(request, env);
  },
};
