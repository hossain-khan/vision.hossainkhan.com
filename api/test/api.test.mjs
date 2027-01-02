import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../src/index.js';
import { getDayOfYearUtc, normalizeFocalPoint, resolveCuration } from '../src/curation.js';
import { buildJsonFeed, buildRssXml } from '../src/feeds.js';

function req(path, headers = {}, method = 'GET') {
  return new Request(`https://vision-api.hossainkhan.com${path}`, { method, headers });
}

describe('H.K. Vision API v1', () => {
  it('returns discovery document at root', async () => {
    const res = await handleRequest(req('/'));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    const body = await res.json();
    assert.equal(body.version, 'v1');
    assert.equal(body.endpoints.projects, '/api/v1/projects');
    assert.equal(body.endpoints.posts, '/api/v1/posts');
  });

  it('returns health check with snapshot counts', async () => {
    const res = await handleRequest(req('/api/v1/health'));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.ok(body.counts.projects > 0);
    assert.ok(body.counts.posts > 0);
    assert.ok(body.counts.pages > 0);
  });

  it('excludes dotfiles and non-content README files from collections', async () => {
    const res = await handleRequest(req('/api/v1/search?limit=100'));
    assert.equal(res.status, 200);
    const body = await res.json();
    for (const item of body.items) {
      assert.ok(!item.slug.startsWith('.'), `Unexpected dotfile slug: ${item.slug}`);
      assert.ok(!/^readme/i.test(item.slug), `Unexpected README slug: ${item.slug}`);
    }
  });

  it('supports OPTIONS CORS preflight', async () => {
    const res = await handleRequest(req('/api/v1/projects', {}, 'OPTIONS'));
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
  });

  it('paginates projects and omits internal search_text', async () => {
    const res = await handleRequest(req('/api/v1/projects?page=1&limit=5'));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.items.length, 5);
    assert.equal(body.pagination.page, 1);
    assert.equal(body.pagination.limit, 5);
    assert.ok(body.pagination.total > 5);
    assert.ok(body.pagination.next?.includes('page=2'));
    assert.equal(body.pagination.prev, null);
    assert.equal('search_text' in body.items[0], false);
    assert.equal(body.items[0].type, 'project');
  });

  it('returns single project by slug with structured EXIF and 404 for unknown', async () => {
    const okRes = await handleRequest(req('/api/v1/projects/crimson-carpet'));
    assert.equal(okRes.status, 200);
    const { data } = await okRes.json();
    assert.equal(data.slug, 'crimson-carpet');
    assert.ok(data.exif?.camera);
    assert.ok(data.body_html.length > 0);
    assert.ok(data.body_markdown.length > 0);
    assert.equal(data.quote?.author, 'Jim Bishop');
    assert.ok(data.quote?.text.includes('Autumn carries more gold'));
    assert.ok(data.body_markdown.includes('>'));
    assert.ok(!data.body_markdown_clean.includes('>'));
    assert.equal('body_markdown_without_quote' in data, false);

    const missing = await handleRequest(req('/api/v1/projects/does-not-exist'));
    assert.equal(missing.status, 404);
  });

  it('returns blog posts with gallery metadata and full content', async () => {
    const res = await handleRequest(req('/api/v1/posts/beacon-of-hope'));
    assert.equal(res.status, 200);
    const { data } = await res.json();
    assert.equal(data.type, 'post');
    assert.ok(data.body_markdown.length > 0);
    assert.ok(data.body_html.length > 0);
    assert.equal(data.quote?.author, 'John F. Kennedy');
    assert.ok(data.quote?.text.includes('tied to the ocean'));
    assert.ok(data.body_markdown.includes('class="gallery"'));
    assert.ok(!data.body_markdown_clean.includes('class="gallery"'));
    assert.ok(!data.body_markdown_clean.includes('tied to the ocean'));
    assert.ok(Array.isArray(data.galleries));
    assert.ok(data.galleries.length >= 1);
    assert.equal(data.galleries[0].layout, 'carousel');
    assert.ok(data.exif?.camera, 'expected blog post exif extracted from JPEG');
    assert.ok(data.galleries[0].images[0].exif?.camera, 'expected gallery image exif extracted from JPEG');
    assert.ok(data.images[0].exif?.camera, 'expected body image exif extracted from JPEG');
  });

  it('supports ETag 304 Not Modified responses', async () => {
    const first = await handleRequest(req('/api/v1/site'));
    assert.equal(first.status, 200);
    const etag = first.headers.get('etag');
    assert.ok(etag);

    const second = await handleRequest(req('/api/v1/site', { 'If-None-Match': etag }));
    assert.equal(second.status, 304);
  });

  it('filters by year, camera, sort, and cross-collection search', async () => {
    const byYear = await handleRequest(req('/api/v1/projects?year=2025'));
    assert.equal(byYear.status, 200);
    const yearBody = await byYear.json();
    assert.ok(yearBody.items.every((item) => item.year === 2025));

    const search = await handleRequest(req('/api/v1/search?q=lighthouse&type=post'));
    assert.equal(search.status, 200);
    const searchBody = await search.json();
    assert.ok(searchBody.items.some((item) => item.slug === 'beacon-of-hope'));
  });

  it('serves Scalar API docs and dynamic OpenAPI server origin', async () => {
    for (const path of ['/docs', '/api/v1/docs']) {
      const res = await handleRequest(req(path));
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /text\/html/);
      const html = await res.text();
      assert.ok(html.includes('@scalar/api-reference'));
      assert.ok(html.includes('/api/v1/openapi.json'));
    }

    const specRes = await handleRequest(new Request('https://vision-api.hossainkhan.com/api/v1/openapi.json'));
    assert.equal(specRes.status, 200);
    const spec = await specRes.json();
    assert.equal(spec.servers[0].url, 'https://vision-api.hossainkhan.com');
    for (const schemaName of ['ContentItem', 'PaginatedItemsResponse', 'ItemDetailResponse', 'ExifInfo', 'QuoteInfo', 'ImageAsset', 'Gallery', 'ErrorResponse']) {
      assert.ok(spec.components?.schemas?.[schemaName], `missing OpenAPI schema ${schemaName}`);
    }
  });

  it('keeps openapi.json in sync with live API routes and payload keys', async () => {
    const spec = await (await handleRequest(req('/api/v1/openapi.json'))).json();
    const schemas = spec.components.schemas;

    const assertKeysDocumented = (obj, schemaName, label) => {
      const schemaProps = Object.keys(schemas[schemaName]?.properties || {});
      for (const key of Object.keys(obj || {})) {
        assert.ok(
          schemaProps.includes(key),
          `OpenAPI drift: "${label}.${key}" is missing from components.schemas.${schemaName}`
        );
      }
    };

    const assertRefsResolve = (node) => {
      if (Array.isArray(node)) {
        node.forEach(assertRefsResolve);
      } else if (node && typeof node === 'object') {
        if (typeof node.$ref === 'string') {
          assert.ok(node.$ref.startsWith('#/'), `Unsupported $ref: ${node.$ref}`);
          const target = node.$ref
            .slice(2)
            .split('/')
            .reduce((cur, part) => (cur && part in cur ? cur[part] : undefined), spec);
          assert.ok(target !== undefined, `Broken OpenAPI $ref: ${node.$ref}`);
        }
        Object.values(node).forEach(assertRefsResolve);
      }
    };

    assertRefsResolve(spec);

    // Every JSON endpoint listed in discovery must exist in openapi.paths
    const discovery = await (await handleRequest(req('/api/v1'))).json();
    assertKeysDocumented(discovery, 'DiscoveryResponse', 'discovery');
    for (const [name, route] of Object.entries(discovery.endpoints)) {
      if (name === 'docs' || name === 'studio') continue; // HTML UI routes, not JSON API endpoints
      assert.ok(spec.paths[route], `OpenAPI drift: discovery endpoint "${route}" missing from openapi.paths`);
    }

    // Verify Health & Site responses
    const health = await (await handleRequest(req('/api/v1/health'))).json();
    assertKeysDocumented(health, 'HealthResponse', 'health');
    assertKeysDocumented(health.counts, 'ApiCounts', 'health.counts');

    const site = await (await handleRequest(req('/api/v1/site'))).json();
    assertKeysDocumented(site, 'SiteResponse', 'site');
    assertKeysDocumented(site.meta, 'SnapshotMeta', 'site.meta');
    assertKeysDocumented(site.site, 'SiteInfo', 'site.site');
    if (site.site.featured) {
      assertKeysDocumented(site.site.featured, 'FeaturedSummary', 'site.site.featured');
    }

    // Verify curated Home response & nested models
    const home = await (await handleRequest(req('/api/v1/home'))).json();
    assertKeysDocumented(home, 'HomeResponse', 'home');
    assertKeysDocumented(home.meta, 'HomeMeta', 'home.meta');
    assertKeysDocumented(home.featured, 'FeaturedSection', 'home.featured');
    if (home.featured.focal_point) {
      assertKeysDocumented(home.featured.focal_point, 'FocalPoint', 'home.featured.focal_point');
    }
    if (home.featured.item) {
      assertKeysDocumented(home.featured.item, 'ContentItem', 'home.featured.item');
    }
    if (home.virtual_rooms[0]) {
      assertKeysDocumented(home.virtual_rooms[0], 'ContentItem', 'home.virtual_rooms[0]');
    }
    if (home.recent_posts[0]) {
      assertKeysDocumented(home.recent_posts[0], 'ContentItem', 'home.recent_posts[0]');
    }

    // Verify Curation endpoint & nested models
    const curRes = await (await handleRequest(req('/api/v1/curation'))).json();
    assertKeysDocumented(curRes, 'CurationResponse', 'curation');
    assertKeysDocumented(curRes.meta, 'HomeMeta', 'curation.meta');
    assertKeysDocumented(curRes.curation, 'CurationConfig', 'curation.curation');
    assertKeysDocumented(curRes.resolved, 'CurationResolved', 'curation.resolved');

    // Verify JSON Feed 1.1 & nested models
    const feedJson = await (await handleRequest(req('/api/v1/feed.json'))).json();
    assertKeysDocumented(feedJson, 'JsonFeedResponse', 'feed.json');
    if (feedJson.items[0]) {
      assertKeysDocumented(feedJson.items[0], 'JsonFeedItem', 'feed.json.items[0]');
      assertKeysDocumented(feedJson.items[0]._hk_vision, 'JsonFeedExtension', 'feed.json.items[0]._hk_vision');
      if (feedJson.items[0].attachments[0]) {
        assertKeysDocumented(feedJson.items[0].attachments[0], 'JsonFeedAttachment', 'feed.json.items[0].attachments[0]');
      }
    }

    // Verify paginated project response & nested models
    const projects = await (await handleRequest(req('/api/v1/projects?limit=1'))).json();
    assertKeysDocumented(projects, 'PaginatedItemsResponse', 'projects');
    assertKeysDocumented(projects.meta, 'ApiMeta', 'projects.meta');
    assertKeysDocumented(projects.pagination, 'Pagination', 'projects.pagination');
    assertKeysDocumented(projects.items[0], 'ContentItem', 'project');

    // Verify blog post detail response & nested EXIF/quote/gallery/image models
    const { data: post } = await (await handleRequest(req('/api/v1/posts/beacon-of-hope'))).json();
    assertKeysDocumented(post, 'ContentItem', 'post');
    if (post.exif) assertKeysDocumented(post.exif, 'ExifInfo', 'post.exif');
    if (post.quote) assertKeysDocumented(post.quote, 'QuoteInfo', 'post.quote');
    if (post.featured_image) assertKeysDocumented(post.featured_image, 'ImageAsset', 'post.featured_image');
    if (post.galleries[0]) {
      assertKeysDocumented(post.galleries[0], 'Gallery', 'post.galleries[0]');
      if (post.galleries[0].images[0]) {
        assertKeysDocumented(post.galleries[0].images[0], 'ImageAsset', 'post.galleries[0].images[0]');
      }
    }
    if (post.images[0]) assertKeysDocumented(post.images[0], 'ImageAsset', 'post.images[0]');
  });

  it('serves GET /api/v1/home with edge caching, featured curation, and recent posts', async () => {
    const res = await handleRequest(req('/api/v1/home'));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.match(res.headers.get('cache-control') || '', /public, max-age=300/);
    const etag = res.headers.get('etag');
    assert.ok(etag);

    const notModified = await handleRequest(req('/api/v1/home', { 'If-None-Match': etag }));
    assert.equal(notModified.status, 304);

    const body = await res.json();
    assert.equal(body.meta.api_version, 'v1');
    assert.ok(body.meta.schema_version);
    assert.ok(body.meta.generated_at);
    assert.ok(['pinned', 'daily_rotation', 'newest'].includes(body.featured.mode));
    assert.ok(body.featured.item?.slug);
    assert.equal(body.featured.item.is_featured, true);
    assert.ok(body.featured.eyebrow.length > 0);
    assert.ok(body.featured.cta_label.length > 0);
    assert.ok(
      body.featured.focal_point === null ||
        (typeof body.featured.focal_point.x === 'number' &&
          typeof body.featured.focal_point.y === 'number')
    );
    assert.ok(body.virtual_rooms.length > 0);
    assert.ok(body.virtual_rooms.every((item) => item.slug !== body.featured.item.slug));
    assert.ok(body.virtual_rooms.every((item) => item.is_featured === false));
    assert.ok(body.recent_posts.length > 0 && body.recent_posts.length <= 6);
  });

  it('adds is_featured on /api/v1/projects and includes site.featured with fixed tagline', async () => {
    const homeBody = await (await handleRequest(req('/api/v1/home'))).json();
    const activeSlug = homeBody.featured.item.slug;
    const activeId = homeBody.featured.item.id;

    const projectsRes = await handleRequest(req('/api/v1/projects?limit=100'));
    assert.equal(projectsRes.status, 200);
    const projectsBody = await projectsRes.json();
    const featuredProjects = projectsBody.items.filter((item) => item.is_featured === true);
    assert.equal(featuredProjects.length, 1);
    assert.equal(featuredProjects[0].slug, activeSlug);
    assert.ok(projectsBody.items.every((item) => typeof item.is_featured === 'boolean'));

    const detailRes = await handleRequest(req(`/api/v1/projects/${activeSlug}`));
    assert.equal((await detailRes.json()).data.is_featured, true);
    const nonFeatured = projectsBody.items.find((item) => item.slug !== activeSlug);
    const otherRes = await handleRequest(req(`/api/v1/projects/${nonFeatured.slug}`));
    assert.equal((await otherRes.json()).data.is_featured, false);

    const siteRes = await handleRequest(req('/api/v1/site'));
    const siteBody = await siteRes.json();
    assert.ok(siteBody.site.tagline.includes('Vision through'), `Expected fixed tagline, got: ${siteBody.site.tagline}`);
    assert.ok(!siteBody.site.tagline.includes('though'));
    assert.equal(siteBody.site.author, 'Hossain Khan');
    assert.equal(siteBody.site.copyright, '© Hossain Khan. All rights reserved.');
    assert.equal(siteBody.site.featured.id, activeId);
    assert.equal(siteBody.site.featured.slug, activeSlug);
    assert.equal(siteBody.site.featured.type, homeBody.featured.item.type);
    assert.equal(siteBody.site.featured.eyebrow, homeBody.featured.eyebrow);
    const socialNames = siteBody.site.socials.map((s) => s.name);
    for (const excluded of ['couch', 'pen-nib', 'connectdevelop']) {
      assert.ok(!socialNames.includes(excluded), `Expected "${excluded}" to be excluded from API socials`);
    }
    assert.ok(socialNames.includes('facebook'));
    assert.ok(socialNames.includes('instagram'));
    assert.ok(socialNames.includes('google-play'));
  });

  it('serves the zero-dependency Studio curator portal and GET /api/v1/curation', async () => {
    for (const path of ['/studio', '/curator']) {
      const res = await handleRequest(req(path));
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /text\/html/);
      assert.match(res.headers.get('x-robots-tag') || '', /noindex/i);
      const html = await res.text();
      assert.ok(html.includes('Curation Builder'));
      assert.ok(html.includes('Content Browser'));
      assert.ok(html.includes('/api/v1/curation'));
      assert.ok(!/<script[^>]+src=["']https?:/i.test(html), 'Studio should have no external script dependencies');
      const scriptMatch = html.match(/<script type="module">([\s\S]*?)<\/script>/);
      assert.ok(scriptMatch, 'Studio should include inline module script');
      // Parse client JS to catch escaped newline or syntax errors inside template literals.
      new Function(scriptMatch[1]);
    }

    const curRes = await handleRequest(req('/api/v1/curation'));
    assert.equal(curRes.status, 200);
    const body = await curRes.json();
    assert.ok(body.curation?.featured);
    assert.ok(Array.isArray(body.curation?.featured_pool));
    assert.ok(Array.isArray(body.curation?.virtual_rooms));
    assert.ok(body.resolved?.featured_slug);
    assert.ok(Array.isArray(body.resolved?.virtual_rooms_slugs));
  });

  it('serves RSS 2.0 (/api/v1/feed.xml) and JSON Feed 1.1 (/api/v1/feed.json) honoring exclusions', async () => {
    const excludedSlugs = ['harder-than-it-seems', 'portrait-at-rumbellow-trail', 'photoshoot-on-rouge-trail'];

    // RSS 2.0
    for (const path of ['/api/v1/feed.xml', '/feed.xml']) {
      const res = await handleRequest(req(path));
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /application\/rss\+xml/);
      assert.equal(res.headers.get('access-control-allow-origin'), '*');
      const etag = res.headers.get('etag');
      assert.ok(etag);
      assert.equal((await handleRequest(req(path, { 'If-None-Match': etag }))).status, 304);
      const xml = await res.text();
      assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
      assert.ok(xml.includes('<rss version="2.0"'));
      assert.ok(xml.includes('<image>'));
      assert.ok(xml.includes('<copyright>© Hossain Khan. All rights reserved.</copyright>'));
      assert.ok(xml.includes('hk_vision_app_icon.png'));
      assert.ok(xml.includes('<content:encoded><![CDATA['));
      assert.ok(xml.includes('<strong>EXIF:</strong>'));
      assert.ok(xml.includes('<enclosure url="https://vision.hossainkhan.com/images/'));
      assert.ok(xml.includes('<media:content url="https://vision.hossainkhan.com/images/'));
      assert.ok(xml.includes('/project/take-the-windy-road'));
      assert.ok(!xml.includes('<description>Take the windy road'));
    }

    const rssAll = await (await handleRequest(req('/api/v1/feed.xml?type=all'))).text();
    assert.ok(rssAll.includes('/blog/beacon-of-hope'));
    for (const slug of excludedSlugs) {
      assert.ok(!rssAll.includes(`/blog/${slug}`), `Excluded post "${slug}" leaked into RSS feed`);
    }

    // JSON Feed 1.1
    for (const path of ['/api/v1/feed.json', '/feed.json']) {
      const res = await handleRequest(req(path));
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /application\/feed\+json/);
      const etag = res.headers.get('etag');
      assert.ok(etag);
      assert.equal((await handleRequest(req(path, { 'If-None-Match': etag }))).status, 304);
      const feed = await res.json();
      assert.equal(feed.version, 'https://jsonfeed.org/version/1.1');
      assert.ok(feed.items.length > 0);
      assert.ok(feed.items.every((item) => item._hk_vision.type === 'project'));
      assert.ok(feed.items[0].attachments.length > 0);
      assert.equal(feed.items[0].attachments[0].mime_type, 'image/jpeg');
    }

    const jsonAll = await (await handleRequest(req('/api/v1/feed.json?type=all'))).json();
    assert.ok(jsonAll.items.some((i) => i._hk_vision.slug === 'beacon-of-hope'));
    for (const slug of excludedSlugs) {
      assert.ok(
        !jsonAll.items.some((i) => i._hk_vision.slug === slug),
        `Excluded post "${slug}" leaked into JSON Feed`
      );
    }

    // ?type=post returns only non-excluded journal posts
    const rssPosts = await (await handleRequest(req('/api/v1/feed.xml?type=post'))).text();
    assert.ok(rssPosts.includes('/blog/beacon-of-hope'));
    assert.ok(!rssPosts.includes('/project/take-the-windy-road'));
    for (const slug of excludedSlugs) {
      assert.ok(!rssPosts.includes(`/blog/${slug}`), `Excluded post "${slug}" leaked into RSS post feed`);
    }

    const jsonPosts = await (await handleRequest(req('/api/v1/feed.json?type=post'))).json();
    assert.ok(jsonPosts.items.length > 0);
    assert.ok(jsonPosts.items.every((i) => i._hk_vision.type === 'post'));
    assert.ok(jsonPosts.items.some((i) => i._hk_vision.slug === 'beacon-of-hope'));
    for (const slug of excludedSlugs) {
      assert.ok(
        !jsonPosts.items.some((i) => i._hk_vision.slug === slug),
        `Excluded post "${slug}" leaked into JSON post feed`
      );
    }
  });

  it('escapes XML special characters and handles missing dates/images in feeds', () => {
    const synthetic = {
      meta: { generated_at: 'not-a-date' },
      site: { title: 'A & B <Vision>', url: 'https://example.com', tagline: 'Tom & "Jerry"' },
      projects: [
        {
          id: 'project:special',
          type: 'project',
          slug: 'special',
          title: `Sun & Sea <"2027"> 'Test'`,
          url: 'https://example.com/project/special?a=1&b=2',
          date: 'bad-date',
          excerpt: '5 < 10 & 10 > 5',
          body_html: '<p>Hi</p>',
          featured_image: null,
          images: [],
          galleries: [],
          exif: null,
          quote: null,
        },
      ],
      posts: [],
    };

    const xml = buildRssXml(synthetic, 'https://api.example.com', 'project');
    assert.ok(xml.includes('<title>A &amp; B &lt;Vision&gt; — Featured Photography</title>'));
    assert.ok(xml.includes('<title>Sun &amp; Sea &lt;&quot;2027&quot;&gt; &apos;Test&apos;</title>'));
    assert.ok(xml.includes('<link>https://example.com/project/special?a=1&amp;b=2</link>'));
    assert.ok(xml.includes('<description>5 &lt; 10 &amp; 10 &gt; 5</description>'));
    assert.ok(!xml.includes('<pubDate>'));
    assert.ok(!xml.includes('<enclosure'));

    const jf = buildJsonFeed(synthetic, 'https://api.example.com', 'project');
    assert.equal(jf.items.length, 1);
    assert.equal(jf.items[0].image, null);
    assert.deepEqual(jf.items[0].attachments, []);
    assert.equal(jf.items[0].title, `Sun & Sea <"2027"> 'Test'`);
  });
});

describe('Curation resolver', () => {
  const mkProject = (slug, date) => ({
    id: `project:${slug}`,
    type: 'project',
    slug,
    title: slug,
    date,
    year: Number(date.slice(0, 4)),
  });

  const sampleProjects = Array.from({ length: 15 }, (_, i) => {
    const num = String(15 - i).padStart(2, '0');
    const day = String(15 - i).padStart(2, '0');
    return mkProject(`proj-${num}`, `2026-10-${day}T12:00:00Z`);
  });
  const samplePosts = Array.from({ length: 8 }, (_, i) => ({
    id: `post:post-${i}`,
    type: 'post',
    slug: `post-${i}`,
    date: `2026-09-${String(20 - i).padStart(2, '0')}T12:00:00Z`,
  }));

  it('handles pinned mode with valid slug and missing slug fallback', () => {
    const valid = resolveCuration(
      { featured: { mode: 'pinned', slug: 'proj-10', eyebrow: 'CUSTOM', cta_label: 'Open' } },
      sampleProjects,
      samplePosts
    );
    assert.equal(valid.mode, 'pinned');
    assert.equal(valid.featured_item.slug, 'proj-10');
    assert.equal(valid.eyebrow, 'CUSTOM');
    assert.equal(valid.cta_label, 'Open');

    const fallback = resolveCuration(
      { featured: { mode: 'pinned', slug: 'missing-slug' } },
      sampleProjects,
      samplePosts
    );
    assert.equal(fallback.featured_item.slug, 'proj-15');
    assert.equal(fallback.eyebrow, 'FEATURED EXHIBITION • 2026');
    assert.equal(fallback.cta_label, 'Enter Exhibition');
  });

  it('handles daily_rotation deterministically by UTC date and skips invalid slugs', () => {
    const config = {
      featured: { mode: 'daily_rotation' },
      featured_pool: ['ghost-1', 'proj-10', 'missing-2', 'proj-11', 'proj-12'],
    };
    const day1 = new Date('2027-01-01T00:00:00Z');
    const day2 = new Date('2027-01-02T00:00:00Z');
    const day1Later = new Date('2027-01-01T23:59:59Z');
    const validPool = ['proj-10', 'proj-11', 'proj-12'];

    const r1 = resolveCuration(config, sampleProjects, samplePosts, day1);
    const r1Again = resolveCuration(config, sampleProjects, samplePosts, day1Later);
    const r2 = resolveCuration(config, sampleProjects, samplePosts, day2);

    assert.equal(r1.featured_item.slug, validPool[getDayOfYearUtc(day1) % validPool.length]);
    assert.equal(r1Again.featured_item.slug, r1.featured_item.slug);
    assert.equal(r2.featured_item.slug, validPool[getDayOfYearUtc(day2) % validPool.length]);
    assert.notEqual(r1.featured_item.slug, r2.featured_item.slug);

    const emptyPool = resolveCuration(
      { featured: { mode: 'daily_rotation' }, featured_pool: ['nope'] },
      sampleProjects,
      samplePosts,
      day1
    );
    assert.equal(emptyPool.featured_item.slug, 'proj-15');
  });

  it('defaults to newest mode when omitted or unknown', () => {
    const omitted = resolveCuration({}, sampleProjects, samplePosts);
    assert.equal(omitted.mode, 'newest');
    assert.equal(omitted.featured_item.slug, 'proj-15');

    const unknown = resolveCuration(
      { featured: { mode: 'random_future_mode' } },
      sampleProjects,
      samplePosts
    );
    assert.equal(unknown.mode, 'newest');
    assert.equal(unknown.featured_item.slug, 'proj-15');
  });

  it('filters virtual_rooms order, excludes featured item, and falls back to next 12', () => {
    const curated = resolveCuration(
      {
        featured: { mode: 'pinned', slug: 'proj-12' },
        virtual_rooms: ['proj-08', 'missing-room', 'proj-12', 'proj-05', 'proj-08', 'proj-14'],
      },
      sampleProjects,
      samplePosts
    );
    assert.deepEqual(
      curated.virtual_rooms.map((p) => p.slug),
      ['proj-08', 'proj-05', 'proj-14']
    );

    const fallback = resolveCuration(
      { featured: { mode: 'pinned', slug: 'proj-15' }, virtual_rooms: [] },
      sampleProjects,
      samplePosts
    );
    assert.equal(fallback.virtual_rooms.length, 12);
    assert.ok(fallback.virtual_rooms.every((p) => p.slug !== 'proj-15'));
    assert.equal(fallback.virtual_rooms[0].slug, 'proj-14');
    assert.equal(fallback.recent_posts.length, 6);
  });

  it('handles omitted, null, and out-of-range focal_point safely', () => {
    assert.equal(normalizeFocalPoint(undefined), null);
    assert.equal(normalizeFocalPoint(null), null);
    assert.equal(normalizeFocalPoint({ x: -0.1, y: 0.5 }), null);
    assert.equal(normalizeFocalPoint({ x: 0.5, y: 1.5 }), null);
    assert.equal(normalizeFocalPoint({ x: '0.5', y: 0.5 }), null);
    assert.deepEqual(normalizeFocalPoint({ x: 0, y: 1 }), { x: 0, y: 1 });
    assert.deepEqual(normalizeFocalPoint({ x: 0.5, y: 0.65 }), { x: 0.5, y: 0.65 });
  });
});
