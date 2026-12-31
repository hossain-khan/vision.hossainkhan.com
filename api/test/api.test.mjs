import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../src/index.js';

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
});
