#!/usr/bin/env node
/**
 * Validates `api/src/generated/content.json` against the contract defined in
 * `api/schemas/content-snapshot.schema.json` using zero external dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(SCRIPT_DIR, '..');
const DATA_FILE = path.join(API_ROOT, 'src', 'generated', 'content.json');

const errors = [];

function check(condition, message) {
  if (!condition) errors.push(message);
}

function validateImageAsset(asset, label) {
  if (asset === null) return;
  check(typeof asset === 'object' && asset !== null, `${label} must be an object or null`);
  if (!asset || typeof asset !== 'object') return;
  check(typeof asset.url === 'string' && /^https?:\/\//.test(asset.url), `${label}.url must be an absolute URL`);
  check(typeof asset.path === 'string' && asset.path.length > 0, `${label}.path must be a non-empty string`);
  if (asset.exif !== null && asset.exif !== undefined) {
    check(typeof asset.exif === 'object', `${label}.exif must be an object or null`);
  }
}

function validateItem(item, expectedType, seenIds) {
  const label = `${expectedType}[${item?.slug || 'unknown'}]`;
  check(typeof item === 'object' && item !== null, `${label} must be an object`);
  if (!item || typeof item !== 'object') return;

  for (const field of ['id', 'type', 'slug', 'title', 'url', 'excerpt', 'body_markdown', 'body_markdown_clean', 'body_html']) {
    check(typeof item[field] === 'string', `${label}.${field} must be a string`);
  }
  check(item.type === expectedType, `${label}.type must be "${expectedType}"`);
  check(!seenIds.has(item.id), `${label}.id "${item.id}" is duplicated`);
  seenIds.add(item.id);
  check(/^https?:\/\//.test(item.url), `${label}.url must be an absolute URL`);
  check(Array.isArray(item.galleries), `${label}.galleries must be an array`);
  check(Array.isArray(item.images), `${label}.images must be an array`);

  if (item.quote !== null && item.quote !== undefined) {
    check(typeof item.quote === 'object', `${label}.quote must be an object or null`);
    check(typeof item.quote.raw === 'string', `${label}.quote.raw must be a string`);
    check(typeof item.quote.text === 'string', `${label}.quote.text must be a string`);
    check(item.quote.author === null || typeof item.quote.author === 'string', `${label}.quote.author must be string or null`);
  }
  if (item.featured_image !== undefined) {
    validateImageAsset(item.featured_image, `${label}.featured_image`);
  }
  for (const [idx, img] of (item.images || []).entries()) {
    validateImageAsset(img, `${label}.images[${idx}]`);
  }
  for (const [gIdx, gallery] of (item.galleries || []).entries()) {
    check(Number.isInteger(gallery.columns) && gallery.columns >= 1, `${label}.galleries[${gIdx}].columns must be >= 1`);
    check(gallery.layout === 'carousel' || gallery.layout === 'grid', `${label}.galleries[${gIdx}].layout invalid`);
    for (const [iIdx, img] of (gallery.images || []).entries()) {
      validateImageAsset(img, `${label}.galleries[${gIdx}].images[${iIdx}]`);
    }
  }
}

if (!fs.existsSync(DATA_FILE)) {
  console.error(`Missing snapshot file: ${DATA_FILE}. Run "npm run build:data" first.`);
  process.exit(1);
}

const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));

for (const key of ['meta', 'site', 'curation', 'projects', 'posts', 'pages']) {
  check(key in data, `Top-level key "${key}" is required`);
}

check(data.meta?.api_version === 'v1', 'meta.api_version must be "v1"');
check(typeof data.meta?.schema_version === 'string', 'meta.schema_version must be a string');
check(typeof data.meta?.generated_at === 'string', 'meta.generated_at must be a string');
check(data.meta?.counts?.projects === data.projects?.length, 'meta.counts.projects mismatch');
check(data.meta?.counts?.posts === data.posts?.length, 'meta.counts.posts mismatch');
check(data.meta?.counts?.pages === data.pages?.length, 'meta.counts.pages mismatch');

check(typeof data.site?.title === 'string' && data.site.title.length > 0, 'site.title required');
check(typeof data.site?.url === 'string' && /^https?:\/\//.test(data.site.url), 'site.url must be absolute URL');
check(Array.isArray(data.site?.navigation), 'site.navigation must be an array');
check(Array.isArray(data.site?.socials), 'site.socials must be an array');

const validModes = new Set(['pinned', 'daily_rotation', 'newest']);
check(typeof data.curation === 'object' && data.curation !== null, 'curation must be an object');
if (data.curation && typeof data.curation === 'object') {
  const featured = data.curation.featured;
  check(typeof featured === 'object' && featured !== null, 'curation.featured must be an object');
  if (featured && typeof featured === 'object' && featured.mode !== undefined) {
    check(validModes.has(featured.mode), `curation.featured.mode invalid: ${featured.mode}`);
  }
  if (featured?.focal_point !== null && featured?.focal_point !== undefined) {
    const fp = featured.focal_point;
    check(
      typeof fp === 'object' &&
        typeof fp.x === 'number' &&
        typeof fp.y === 'number' &&
        fp.x >= 0 &&
        fp.x <= 1 &&
        fp.y >= 0 &&
        fp.y <= 1,
      'curation.featured.focal_point must have numeric x, y in [0, 1]'
    );
  }
  check(Array.isArray(data.curation.featured_pool), 'curation.featured_pool must be an array');
  check(Array.isArray(data.curation.virtual_rooms), 'curation.virtual_rooms must be an array');
}

const seenIds = new Set();
for (const item of data.projects || []) validateItem(item, 'project', seenIds);
for (const item of data.posts || []) validateItem(item, 'post', seenIds);
for (const item of data.pages || []) validateItem(item, 'page', seenIds);

if (errors.length > 0) {
  console.error(`Snapshot validation failed with ${errors.length} error(s):`);
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

console.log(
  `Snapshot valid: ${data.projects.length} projects, ${data.posts.length} posts, ${data.pages.length} pages.`
);
