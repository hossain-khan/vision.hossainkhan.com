/**
 * Standard RSS 2.0 (`/api/v1/feed.xml`) and JSON Feed 1.1 (`/api/v1/feed.json`)
 * generators for H.K. Vision.
 *
 * Zero external dependencies. Automatically honors `api_exclude: true` because
 * excluded items are omitted from the snapshot at build time.
 */

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeCdata(value) {
  return String(value ?? '').replace(/\]\]>/g, ']]]]><![CDATA[>');
}

function stripLeadingTitle(text, title) {
  const s = String(text || '').trim();
  const t = String(title || '').trim();
  if (!s || !t) return s;
  if (s.startsWith(t)) {
    const rest = s.slice(t.length).replace(/^[\s—–\-:]+/, '').trim();
    if (rest) return rest;
  }
  return s;
}

function buildContentHtml(item) {
  let html = String(item.body_html || '').trim();
  const title = String(item.title || '').trim();
  // Remove a leading heading (optionally preceded by the hero image paragraph)
  // that merely repeats the item title.
  if (title) {
    let prefix = '';
    if (html.startsWith('<p><img ')) {
      const endP = html.indexOf('></p>');
      if (endP !== -1) {
        prefix = html.slice(0, endP + 5);
      }
    }
    const rest = html.slice(prefix.length).trimStart();
    for (const tag of ['h1', 'h2', 'h3']) {
      const open = `<${tag}>`;
      const close = `</${tag}>`;
      if (rest.startsWith(open)) {
        const closeIdx = rest.indexOf(close);
        if (closeIdx !== -1) {
          const inner = rest.slice(open.length, closeIdx).trim();
          if (inner === title || inner === escapeXml(title)) {
            const after = rest.slice(closeIdx + close.length).trimStart();
            html = prefix ? `${prefix}\n${after}` : after;
          }
          break;
        }
      }
    }
  }
  if (item.exif?.raw) {
    html += `\n<p><small><strong>EXIF:</strong> ${escapeXml(item.exif.raw)}</small></p>`;
  }
  return html.trim();
}

function guessMimeType(url) {
  const clean = String(url || '').split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function selectFeedItems(snapshot, typeParam) {
  const mode = (typeParam || 'project').toLowerCase();
  let items;
  if (mode === 'post' || mode === 'posts') {
    items = [...(snapshot.posts || [])];
  } else if (mode === 'all') {
    items = [...(snapshot.projects || []), ...(snapshot.posts || [])];
  } else {
    items = [...(snapshot.projects || [])];
  }

  return items.sort(
    (a, b) => (b.date || '').localeCompare(a.date || '') || a.slug.localeCompare(b.slug)
  );
}

/**
 * Returns the best full-resolution image URL for download/archival (prefers
 * original body JPEG so EXIF metadata is preserved), falling back to featured_image.
 */
function primaryFullImageUrl(item) {
  return item.images?.[0]?.url || item.featured_image?.url || null;
}

/**
 * Collects unique downloadable image attachments for an item (full-res original
 * plus any gallery images).
 */
function collectAttachments(item) {
  const seen = new Set();
  const attachments = [];

  const push = (url, title) => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    attachments.push({
      url,
      mime_type: guessMimeType(url),
      title: title || item.title,
    });
  };

  for (const img of item.images || []) {
    push(img.url, img.alt || item.title);
  }
  for (const gallery of item.galleries || []) {
    for (const img of gallery.images || []) {
      push(img.url, img.alt || item.title);
    }
  }
  if (attachments.length === 0 && item.featured_image?.url) {
    push(item.featured_image.url, item.title);
  }

  return attachments;
}

function feedTitleForMode(siteTitle, mode) {
  const m = (mode || 'project').toLowerCase();
  if (m === 'post' || m === 'posts') return `${siteTitle} — Journal`;
  if (m === 'all') return `${siteTitle} — Featured & Journal`;
  return `${siteTitle} — Featured Photography`;
}

function toRfc822(isoDate) {
  if (!isoDate) return null;
  const dt = new Date(isoDate);
  return Number.isNaN(dt.getTime()) ? null : dt.toUTCString();
}

export function buildRssXml(snapshot, origin, typeParam = 'project') {
  const mode = (typeParam || 'project').toLowerCase();
  const normalizedType =
    mode === 'post' || mode === 'posts' ? 'post' : mode === 'all' ? 'all' : 'project';
  const items = selectFeedItems(snapshot, normalizedType);
  const querySuffix = normalizedType === 'project' ? '' : `?type=${normalizedType}`;
  const selfUrl = `${origin}/api/v1/feed.xml${querySuffix}`;
  const siteUrl = snapshot.site?.url || 'https://vision.hossainkhan.com';
  const siteTitle = snapshot.site?.title || 'H.K. Vision';
  const feedTitle = feedTitleForMode(siteTitle, normalizedType);
  const description =
    snapshot.site?.tagline || `${siteTitle} photography portfolio and journal.`;
  const lastBuildDate = toRfc822(snapshot.meta?.generated_at) || new Date().toUTCString();

  const itemXml = items
    .map((item) => {
      const fullImg = primaryFullImageUrl(item);
      const mime = fullImg ? guessMimeType(fullImg) : null;
      const pubDate = toRfc822(item.date);
      const summary = stripLeadingTitle(item.excerpt, item.title);
      const contentHtml = buildContentHtml(item);

      const lines = [
        '    <item>',
        `      <title>${escapeXml(item.title)}</title>`,
        `      <link>${escapeXml(item.url)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(item.url)}</guid>`,
      ];
      if (pubDate) lines.push(`      <pubDate>${escapeXml(pubDate)}</pubDate>`);
      if (summary) lines.push(`      <description>${escapeXml(summary)}</description>`);
      if (contentHtml) lines.push(`      <content:encoded><![CDATA[${escapeCdata(contentHtml)}]]></content:encoded>`);
      lines.push(`      <category>${escapeXml(item.type)}</category>`);
      if (fullImg) {
        lines.push(`      <enclosure url="${escapeXml(fullImg)}" length="0" type="${escapeXml(mime)}" />`);
        lines.push(`      <media:content url="${escapeXml(fullImg)}" type="${escapeXml(mime)}" medium="image" />`);
      }
      lines.push('    </item>');
      return lines.join('\n');
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>${escapeXml(feedTitle)}</title>
    <link>${escapeXml(siteUrl)}</link>
    <description>${escapeXml(description)}</description>
    <copyright>${escapeXml(snapshot.site?.copyright || '© Hossain Khan. All rights reserved.')}</copyright>
    <language>en-us</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
    <image>
      <url>${escapeXml(`${siteUrl}/images/hk_vision_app_icon.png`)}</url>
      <title>${escapeXml(feedTitle)}</title>
      <link>${escapeXml(siteUrl)}</link>
    </image>
    <atom:link href="${escapeXml(selfUrl)}" rel="self" type="application/rss+xml" />
${itemXml}
  </channel>
</rss>
`;
}

export function buildJsonFeed(snapshot, origin, typeParam = 'project') {
  const mode = (typeParam || 'project').toLowerCase();
  const normalizedType =
    mode === 'post' || mode === 'posts' ? 'post' : mode === 'all' ? 'all' : 'project';
  const items = selectFeedItems(snapshot, normalizedType);
  const querySuffix = normalizedType === 'project' ? '' : `?type=${normalizedType}`;
  const siteUrl = snapshot.site?.url || 'https://vision.hossainkhan.com';
  const siteTitle = snapshot.site?.title || 'H.K. Vision';

  return {
    version: 'https://jsonfeed.org/version/1.1',
    title: feedTitleForMode(siteTitle, normalizedType),
    home_page_url: siteUrl,
    feed_url: `${origin}/api/v1/feed.json${querySuffix}`,
    description: snapshot.site?.tagline || `${siteTitle} photography portfolio and journal.`,
    icon: `${siteUrl}/images/hk_vision_app_icon.png`,
    favicon: `${siteUrl}/images/favicon.svg`,
    language: 'en-US',
    authors: [
      {
        name: 'Hossain Khan',
        url: `${siteUrl}/about`,
      },
    ],
    items: items.map((item) => {
      const attachments = collectAttachments(item);
      const image = item.featured_image?.url || attachments[0]?.url || null;
      const entry = {
        id: item.url,
        url: item.url,
        title: item.title,
        summary: item.excerpt || '',
        content_html: item.body_html || '',
        date_published: item.date || null,
        image,
        attachments,
        tags: [item.type],
        _hk_vision: {
          id: item.id,
          type: item.type,
          slug: item.slug,
          exif: item.exif || null,
          quote: item.quote || null,
        },
      };
      return entry;
    }),
  };
}
