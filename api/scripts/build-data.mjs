#!/usr/bin/env node
/**
 * Exports vision.hossainkhan.com Jekyll content into a normalized JSON snapshot
 * bundled into the Cloudflare Worker (`api/src/generated/content.json`).
 *
 * Zero external dependencies so it runs fast in Cloudflare Workers Builds and CI.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readJpegExif, mergeExif } from './exif.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(SCRIPT_DIR, '..');
const REPO_ROOT = path.resolve(API_ROOT, '..');
const OUT_DIR = path.join(API_ROOT, 'src', 'generated');
const OUT_FILE = path.join(OUT_DIR, 'content.json');

const SITE_URL = (process.env.SITE_URL || 'https://vision.hossainkhan.com').replace(/\/+$/, '');
const SCHEMA_VERSION = '1.0.0';
// Social icon entries kept on the website footer/JSON-LD but excluded from the API.
const API_EXCLUDED_SOCIALS = new Set(['couch', 'pen-nib', 'connectdevelop']);

function toAbsoluteUrl(urlPath) {
  if (!urlPath) return null;
  const trimmed = String(urlPath).trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${SITE_URL}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

function unquote(value) {
  const s = value.trim();
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    const inner = s.slice(1, -1);
    return s.startsWith("'") ? inner.replace(/''/g, "'") : inner.replace(/\\"/g, '"');
  }
  return s;
}

function parseScalar(raw) {
  const s = raw.trim();
  if (s === '' || s === 'null' || s === '~') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+$/.test(s)) return Number(s);
  return unquote(s);
}

/**
 * Parses YAML front matter from a Jekyll Markdown file.
 */
function parseFrontMatter(rawContent) {
  const normalized = rawContent.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    return { data: {}, body: normalized.trim() };
  }

  const data = {};
  const lines = match[1].split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim();
    const val = line.slice(colonIdx + 1);
    data[key] = parseScalar(val);
  }
  return { data, body: match[2].trim() };
}

/**
 * Lightweight parser for the fields we expose from `_data/settings.yml`.
 */
function parseSettings(filePath) {
  const defaults = {
    title: 'H.K. Vision',
    author: 'Hossain Khan',
    copyright: '© Hossain Khan. All rights reserved.',
    url: SITE_URL,
    tagline: '',
    favicon: null,
    navigation: [],
    socials: [],
    legacy_photos_feed: `${SITE_URL}/photos.json`,
  };
  if (!fs.existsSync(filePath)) return defaults;

  const lines = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n').split('\n');
  let section = null;
  let inMenuItems = false;
  let currentMenu = null;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const topMatch = line.match(/^([a-z_]+):\s*$/);
    if (topMatch) {
      section = topMatch[1];
      inMenuItems = false;
      currentMenu = null;
      continue;
    }

    if (section === 'basic_settings') {
      const m = line.match(/^\s{2}([a-z_]+):\s*(.*)$/);
      if (m) {
        if (m[1] === 'site_title') defaults.title = unquote(m[2]);
        if (m[1] === 'favicon_image') defaults.favicon = toAbsoluteUrl(unquote(m[2]));
      }
    } else if (section === 'footer_settings') {
      const m = line.match(/^\s{2}([a-z_]+):\s*(.*)$/);
      if (m && m[1] === 'footer_tagline') {
        defaults.tagline = unquote(m[2]);
      }
    } else if (section === 'menu_settings') {
      if (/^\s{2}menu_items:\s*$/.test(line)) {
        inMenuItems = true;
        continue;
      }
      if (inMenuItems) {
        const start = line.match(/^\s{4}-\s*title:\s*(.*)$/);
        if (start) {
          currentMenu = { title: unquote(start[1]), url: '/' };
          defaults.navigation.push(currentMenu);
          continue;
        }
        const urlMatch = line.match(/^\s{6}url:\s*(.*)$/);
        if (urlMatch && currentMenu) {
          const rawUrl = unquote(urlMatch[1]);
          currentMenu.url = toAbsoluteUrl(rawUrl) || rawUrl;
        }
      }
    } else if (section === 'social_settings') {
      const m = line.match(/^\s{2}([a-z0-9-]+)_url:\s*(.*)$/i);
      if (m) {
        const value = unquote(m[2]);
        if (value && !API_EXCLUDED_SOCIALS.has(m[1].toLowerCase())) {
          defaults.socials.push({ name: m[1], url: value });
        }
      }
    }
  }

  return defaults;
}

/**
 * Extracts structured EXIF metadata from project subtitles like:
 * "f: 1.68, t: 1/507, l: 6.9mm, Pixel 9 Pro XL"
 */
function parseExif(subtitle) {
  if (!subtitle || typeof subtitle !== 'string') return null;
  const raw = subtitle.trim();
  if (!raw) return null;

  const apertureMatch = raw.match(/\bf\s*:\s*([^,]+)/i);
  const shutterMatch = raw.match(/\bt\s*:\s*([^,]+)/i);
  const focalMatch = raw.match(/\bl\s*:\s*([^,]+)/i);
  const isoMatch = raw.match(/\biso\s*:?\s*(\d+)/i);

  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const cameraParts = parts.filter((p) => !/^(?:f|t|l|iso)\s*:/i.test(p) && !/^iso\s+\d+/i.test(p));
  const camera = cameraParts.length ? cameraParts.join(', ') : null;

  if (!apertureMatch && !shutterMatch && !focalMatch && !isoMatch && !camera) {
    return { raw, aperture: null, shutter_speed: null, focal_length: null, iso: null, camera: null };
  }

  return {
    raw,
    aperture: apertureMatch ? apertureMatch[1].trim() : null,
    shutter_speed: shutterMatch ? shutterMatch[1].trim() : null,
    focal_length: focalMatch ? focalMatch[1].trim() : null,
    iso: isoMatch ? isoMatch[1].trim() : null,
    camera,
  };
}

function loadImageVariants() {
  const variantsFile = path.join(REPO_ROOT, '_data', 'image_variants.json');
  if (!fs.existsSync(variantsFile)) return {};
  try {
    return JSON.parse(fs.readFileSync(variantsFile, 'utf8'));
  } catch {
    return {};
  }
}

const exifCache = new Map();

function getJpegExifForPath(imagePath) {
  if (!imagePath || !imagePath.startsWith('/')) return null;
  if (exifCache.has(imagePath)) return exifCache.get(imagePath);
  let decodedPath = imagePath;
  try {
    decodedPath = decodeURIComponent(imagePath);
  } catch {
    // keep raw path if decoding fails
  }
  const fullPath = path.join(REPO_ROOT, decodedPath.replace(/^\/+/, ''));
  // Ensure resolved path stays inside REPO_ROOT.
  const resolved = path.resolve(fullPath);
  const exif = resolved.startsWith(REPO_ROOT + path.sep) ? readJpegExif(resolved) : null;
  exifCache.set(imagePath, exif);
  return exif;
}

function buildImageAsset(imagePath, variantsMap, alt = '') {
  if (!imagePath) return null;
  const cleanPath = String(imagePath).trim();
  const variant = variantsMap[cleanPath] || null;
  return {
    url: toAbsoluteUrl(cleanPath),
    path: cleanPath,
    alt: alt || '',
    width: variant?.width ?? null,
    height: variant?.height ?? null,
    variants: variant
      ? {
          webp_800: variant.webp_800 ? toAbsoluteUrl(variant.webp_800) : null,
          webp_1600: variant.webp_1600 ? toAbsoluteUrl(variant.webp_1600) : null,
        }
      : null,
    exif: getJpegExifForPath(cleanPath),
  };
}

function extractGalleries(markdownBody, variantsMap) {
  const galleries = [];
  const galleryRegex = /<div\s+[^>]*class=["'][^"']*\bgallery\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi;
  let match;
  while ((match = galleryRegex.exec(markdownBody)) !== null) {
    const openTag = match[0].slice(0, match[0].indexOf('>') + 1);
    const colMatch = openTag.match(/data-columns=["']?(\d+)["']?/i);
    const columns = colMatch ? Math.max(1, Number(colMatch[1])) : 1;
    const inner = match[1];
    const images = [];
    const imgRegex = /<img\s+([^>]+)>/gi;
    let imgMatch;
    while ((imgMatch = imgRegex.exec(inner)) !== null) {
      const attrs = imgMatch[1];
      const srcMatch = attrs.match(/\bsrc=["']([^"']+)["']/i);
      const altMatch = attrs.match(/\balt=["']([^"']*)["']/i);
      if (srcMatch) {
        images.push(buildImageAsset(srcMatch[1], variantsMap, altMatch ? altMatch[1] : ''));
      }
    }
    galleries.push({
      columns,
      layout: columns === 1 ? 'carousel' : 'grid',
      images,
    });
  }
  return galleries;
}

function extractBodyImages(markdownBody, variantsMap) {
  const seen = new Set();
  const images = [];

  const mdImgRegex = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let m;
  while ((m = mdImgRegex.exec(markdownBody)) !== null) {
    const src = m[2].trim();
    if (!seen.has(src)) {
      seen.add(src);
      images.push(buildImageAsset(src, variantsMap, m[1].trim()));
    }
  }

  const htmlImgRegex = /<img\s+([^>]+)>/gi;
  while ((m = htmlImgRegex.exec(markdownBody)) !== null) {
    const attrs = m[1];
    const srcMatch = attrs.match(/\bsrc=["']([^"']+)["']/i);
    const altMatch = attrs.match(/\balt=["']([^"']*)["']/i);
    if (srcMatch) {
      const src = srcMatch[1].trim();
      if (!seen.has(src)) {
        seen.add(src);
        images.push(buildImageAsset(src, variantsMap, altMatch ? altMatch[1] : ''));
      }
    }
  }

  return images;
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;');
}

function renderInlineMarkdown(text) {
  let out = escapeHtml(text);
  // Images
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, alt, src) => {
    const absSrc = toAbsoluteUrl(src) || src;
    return `<img src="${escapeAttr(absSrc)}" alt="${escapeAttr(alt)}">`;
  });
  // Links
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
    const absHref = href.startsWith('/') ? toAbsoluteUrl(href) : href;
    return `<a href="${escapeAttr(absHref)}">${label}</a>`;
  });
  // Inline code
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Bold + italic
  out = out.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/(^|\s)_([^_]+)_(?=\s|$|[.,!?;:])/g, '$1<em>$2</em>');
  return out;
}

/**
 * Converts Jekyll Markdown content (including embedded HTML blocks like galleries)
 * into clean HTML suitable for web or mobile API consumers.
 */
function markdownToHtml(md) {
  const blocks = md.replace(/\r\n/g, '\n').split(/\n{2,}/);
  const htmlBlocks = [];

  for (const rawBlock of blocks) {
    const block = rawBlock.trim();
    if (!block) continue;

    // Preserve raw HTML blocks (e.g. gallery divs) with absolute image URLs
    if (/^<(?:div|figure|iframe|table|section)\b/i.test(block)) {
      const normalized = block.replace(/(\bsrc=["'])(\/[^"']+)(["'])/gi, (_, pre, p, post) => {
        return `${pre}${toAbsoluteUrl(p)}${post}`;
      });
      htmlBlocks.push(normalized);
      continue;
    }

    // Headings
    const headingMatch = block.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      htmlBlocks.push(`<h${level}>${renderInlineMarkdown(headingMatch[2].trim())}</h${level}>`);
      continue;
    }

    // Blockquotes
    if (block.split('\n').every((l) => l.trim().startsWith('>'))) {
      const inner = block
        .split('\n')
        .map((l) => l.trim().replace(/^>\s?/, ''))
        .join(' ');
      htmlBlocks.push(`<blockquote><p>${renderInlineMarkdown(inner)}</p></blockquote>`);
      continue;
    }

    // Unordered lists
    const lines = block.split('\n');
    if (lines.every((l) => /^\s*[*+-]\s+/.test(l))) {
      const items = lines.map((l) => `<li>${renderInlineMarkdown(l.replace(/^\s*[*+-]\s+/, '').trim())}</li>`);
      htmlBlocks.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Default paragraph
    htmlBlocks.push(`<p>${lines.map((l) => renderInlineMarkdown(l.trim())).join('<br>')}</p>`);
  }

  return htmlBlocks.join('\n');
}

/**
 * Extracts a structured quote from the Markdown body and returns both the
 * parsed quote object and the Markdown body with that blockquote removed.
 */
function extractQuote(markdownBody) {
  const lines = markdownBody.replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let start = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const isQuoteLine = /^\s*>/.test(lines[i]);
    if (isQuoteLine && start === -1) {
      start = i;
    } else if (!isQuoteLine && start !== -1) {
      blocks.push({ start, end: i });
      start = -1;
    }
  }
  if (start !== -1) {
    blocks.push({ start, end: lines.length });
  }

  if (blocks.length === 0) {
    return { quote: null, bodyWithoutQuote: markdownBody };
  }

  // Use the last blockquote block in the content (quotes appear at the end of posts/projects).
  const target = blocks[blocks.length - 1];
  const rawLines = lines.slice(target.start, target.end);
  const raw = rawLines
    .map((line) => line.replace(/^\s*>\s?/, '').trim())
    .filter(Boolean)
    .join(' ')
    .trim();

  if (!raw) {
    return { quote: null, bodyWithoutQuote: markdownBody };
  }

  let text = raw;
  let author = null;

  const quotedMatch = raw.match(/^["“]([\s\S]+?)["”](?:\s*[-–—]\s*(.+))?$/);
  if (quotedMatch) {
    text = quotedMatch[1].trim();
    author = quotedMatch[2] ? quotedMatch[2].trim() : null;
  }

  const remainingLines = [...lines.slice(0, target.start), ...lines.slice(target.end)];
  const bodyWithoutQuote = remainingLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    quote: { raw, text, author },
    bodyWithoutQuote,
  };
}

function stripGalleryBlocks(markdownBody) {
  return markdownBody
    .replace(/<div\s+[^>]*class=["'][^"']*\bgallery\b[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function toPlainText(md) {
  return md
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeExcerpt(frontMatter, plainText, maxLen = 220) {
  if (frontMatter.description && String(frontMatter.description).trim()) {
    return String(frontMatter.description).trim();
  }
  if (plainText.length <= maxLen) return plainText;
  const truncated = plainText.slice(0, maxLen);
  const lastSpace = truncated.lastIndexOf(' ');
  return `${(lastSpace > 80 ? truncated.slice(0, lastSpace) : truncated).trim()}…`;
}

function deriveSlug(filename, type) {
  const base = filename.replace(/\.md$/i, '');
  if (type === 'page') return base;
  return base.replace(/^\d{4}-\d{2}-\d{2}-/, '');
}

function deriveDate(frontMatter, filename) {
  if (frontMatter.date) {
    const raw = String(frontMatter.date).trim();
    const isoMatch = raw.match(/^(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}:\d{2}))?/);
    if (isoMatch) {
      return isoMatch[2] ? `${isoMatch[1]}T${isoMatch[2]}Z` : `${isoMatch[1]}T00:00:00Z`;
    }
    return raw;
  }
  const fileMatch = filename.match(/^(\d{4}-\d{2}-\d{2})-/);
  return fileMatch ? `${fileMatch[1]}T00:00:00Z` : null;
}

function derivePath(type, slug) {
  if (type === 'project') return `/project/${slug}`;
  if (type === 'post') return `/blog/${slug}`;
  return `/${slug}`;
}

function loadCollection(dirName, type, variantsMap) {
  const dirPath = path.join(REPO_ROOT, dirName);
  if (!fs.existsSync(dirPath)) return { items: [], excluded: 0 };

  const files = fs
    .readdirSync(dirPath)
    .filter((f) => f.endsWith('.md') && !f.startsWith('.') && !f.startsWith('_'))
    .sort();

  const items = [];
  let excluded = 0;

  for (const filename of files) {
    const raw = fs.readFileSync(path.join(dirPath, filename), 'utf8');
    // Match Jekyll behavior: skip non-content files without YAML front matter.
    if (!raw.replace(/\r\n/g, '\n').startsWith('---\n')) {
      continue;
    }
    const { data, body } = parseFrontMatter(raw);

    // Opt-out privacy control: skip items explicitly excluded from the public API.
    if (data.api_exclude === true || data.published === false) {
      excluded += 1;
      continue;
    }

    const slug = deriveSlug(filename, type);
    const routePath = derivePath(type, slug);
    const date = deriveDate(data, filename);
    const yearMatch = date ? date.match(/^(\d{4})/) : null;
    const year = yearMatch ? Number(yearMatch[1]) : null;
    const subtitle = data.subtitle ? String(data.subtitle).trim() : null;
    const featuredImage = data.featured_image
      ? buildImageAsset(data.featured_image, variantsMap, data.title ? String(data.title).trim() : slug)
      : null;
    const galleries = extractGalleries(body, variantsMap);
    const bodyImages = extractBodyImages(body, variantsMap);
    const subtitleExif = type === 'project' ? parseExif(subtitle) : null;
    const fallbackExif =
      featuredImage?.exif || bodyImages.find((img) => img.exif)?.exif || null;
    const exif = type === 'page' ? null : mergeExif(subtitleExif, fallbackExif);
    const plainText = toPlainText(body);
    const { quote, bodyWithoutQuote } = extractQuote(body);
    const bodyClean = stripGalleryBlocks(bodyWithoutQuote);
    const title = data.title ? String(data.title).trim() : slug;

    const searchParts = [
      title,
      subtitle || '',
      data.description ? String(data.description) : '',
      plainText,
      exif?.camera || '',
      exif?.focal_length || '',
    ];

    items.push({
      id: `${type}:${slug}`,
      type,
      slug,
      title,
      subtitle,
      description: data.description ? String(data.description).trim() : null,
      date,
      year,
      url: `${SITE_URL}${routePath}`,
      path: routePath,
      featured_image: featuredImage,
      exif,
      quote,
      excerpt: makeExcerpt(data, plainText),
      body_markdown: body,
      body_markdown_clean: bodyClean,
      body_html: markdownToHtml(body),
      galleries,
      images: bodyImages,
      search_text: searchParts.join(' ').toLowerCase(),
    });
  }

  // Default order: newest first (pages sorted by title).
  if (type === 'page') {
    items.sort((a, b) => a.title.localeCompare(b.title));
  } else {
    items.sort((a, b) => {
      const da = a.date || '';
      const db = b.date || '';
      return db.localeCompare(da) || a.slug.localeCompare(b.slug);
    });
  }

  return { items, excluded };
}

function getSourceCommit() {
  if (process.env.WORKERS_CI_COMMIT_SHA) return process.env.WORKERS_CI_COMMIT_SHA;
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }).trim();
  } catch {
    return null;
  }
}

function loadCurationConfig() {
  const curationFile = path.join(REPO_ROOT, '_data', 'curation.json');
  const fallback = {
    featured: {
      mode: 'newest',
      slug: null,
      type: 'project',
      eyebrow: null,
      cta_label: 'Enter Exhibition',
      focal_point: null,
    },
    featured_pool: [],
    virtual_rooms: [],
  };
  if (!fs.existsSync(curationFile)) return fallback;
  return JSON.parse(fs.readFileSync(curationFile, 'utf8'));
}

function main() {
  const variantsMap = loadImageVariants();
  const site = parseSettings(path.join(REPO_ROOT, '_data', 'settings.yml'));
  const curation = loadCurationConfig();

  const projects = loadCollection('_projects', 'project', variantsMap);
  const posts = loadCollection('_posts', 'post', variantsMap);
  const pages = loadCollection('_pages', 'page', variantsMap);

  const snapshot = {
    meta: {
      schema_version: SCHEMA_VERSION,
      api_version: 'v1',
      generated_at: new Date().toISOString(),
      source_commit: getSourceCommit(),
      counts: {
        projects: projects.items.length,
        posts: posts.items.length,
        pages: pages.items.length,
        excluded: projects.excluded + posts.excluded + pages.excluded,
      },
    },
    site,
    curation,
    projects: projects.items,
    posts: posts.items,
    pages: pages.items,
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');

  console.log(
    `Generated ${path.relative(REPO_ROOT, OUT_FILE)}: ` +
      `${projects.items.length} projects, ${posts.items.length} posts, ${pages.items.length} pages ` +
      `(${snapshot.meta.counts.excluded} excluded).`
  );
}

main();
