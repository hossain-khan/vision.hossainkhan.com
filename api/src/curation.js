/**
 * Server-driven curation resolver for H.K. Vision API (`GET /api/v1/home`,
 * `site.featured`, and `is_featured` on project items).
 *
 * Designed to run at request time inside the Cloudflare Worker so
 * `daily_rotation` reflects the live UTC date without requiring a redeploy.
 */

export const DEFAULT_CTA_LABEL = 'Enter Exhibition';
export const DEFAULT_VIRTUAL_ROOMS_FALLBACK_COUNT = 12;
export const DEFAULT_RECENT_POSTS_COUNT = 6;
const VALID_MODES = new Set(['pinned', 'daily_rotation', 'newest']);

/**
 * Returns the 1-indexed day of year in UTC (1..366) for a given Date.
 */
export function getDayOfYearUtc(date = new Date()) {
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 0);
  const currentDay = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return Math.floor((currentDay - startOfYear) / 86_400_000);
}

/**
 * Validates a normalized focal point `{ x: 0..1, y: 0..1 }`.
 * Returns `null` when omitted, null, or invalid.
 */
export function normalizeFocalPoint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const { x, y } = raw;
  if (typeof x !== 'number' || typeof y !== 'number') return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x, y };
}

function sortNewestFirst(items) {
  return [...items].sort(
    (a, b) => (b.date || '').localeCompare(a.date || '') || a.slug.localeCompare(b.slug)
  );
}

function findBySlug(items, slug) {
  if (!slug || typeof slug !== 'string') return null;
  return items.find((item) => item.slug === slug) || null;
}

function defaultEyebrow(item) {
  return item?.year ? `FEATURED EXHIBITION • ${item.year}` : 'FEATURED EXHIBITION';
}

/**
 * Resolves the active featured exhibition, virtual rooms shelf, and recent posts
 * from a curation config and the snapshot collections.
 */
export function resolveCuration(curationConfig, projects = [], posts = [], now = new Date()) {
  const config = curationConfig && typeof curationConfig === 'object' ? curationConfig : {};
  const featuredCfg =
    config.featured && typeof config.featured === 'object' ? config.featured : {};

  const newestProjects = sortNewestFirst(projects);
  const newestPosts = sortNewestFirst(posts);

  const rawMode = typeof featuredCfg.mode === 'string' ? featuredCfg.mode.trim() : 'newest';
  const mode = VALID_MODES.has(rawMode) ? rawMode : 'newest';

  let featuredItem = null;

  if (mode === 'pinned') {
    const preferredType = featuredCfg.type === 'post' ? 'post' : 'project';
    const targetList = preferredType === 'post' ? newestPosts : newestProjects;
    featuredItem = findBySlug(targetList, featuredCfg.slug) || newestProjects[0] || null;
  } else if (mode === 'daily_rotation') {
    const poolSlugs = Array.isArray(config.featured_pool) ? config.featured_pool : [];
    const validPool = [];
    const seen = new Set();
    for (const slug of poolSlugs) {
      const match = findBySlug(newestProjects, slug);
      if (match && !seen.has(match.id)) {
        seen.add(match.id);
        validPool.push(match);
      }
    }
    if (validPool.length > 0) {
      const dayOfYear = getDayOfYearUtc(now);
      featuredItem = validPool[dayOfYear % validPool.length];
    } else {
      featuredItem = newestProjects[0] || null;
    }
  } else {
    // mode === 'newest'
    featuredItem = newestProjects[0] || null;
  }

  const featuredId = featuredItem ? featuredItem.id : null;
  const eyebrow =
    typeof featuredCfg.eyebrow === 'string' && featuredCfg.eyebrow.trim()
      ? featuredCfg.eyebrow.trim()
      : defaultEyebrow(featuredItem);
  const ctaLabel =
    typeof featuredCfg.cta_label === 'string' && featuredCfg.cta_label.trim()
      ? featuredCfg.cta_label.trim()
      : DEFAULT_CTA_LABEL;
  const focalPoint = normalizeFocalPoint(featuredCfg.focal_point);

  // Resolve virtual_rooms shelf: ordered configured slugs excluding featuredItem,
  // falling back to the next 12 newest projects after featuredItem.
  const configuredRoomSlugs = Array.isArray(config.virtual_rooms) ? config.virtual_rooms : [];
  const virtualRooms = [];
  const seenRoomIds = new Set();

  for (const slug of configuredRoomSlugs) {
    const match = findBySlug(newestProjects, slug);
    if (!match) continue;
    if (match.id === featuredId || seenRoomIds.has(match.id)) continue;
    seenRoomIds.add(match.id);
    virtualRooms.push(match);
  }

  if (virtualRooms.length === 0) {
    for (const project of newestProjects) {
      if (project.id === featuredId) continue;
      virtualRooms.push(project);
      if (virtualRooms.length >= DEFAULT_VIRTUAL_ROOMS_FALLBACK_COUNT) break;
    }
  }

  const recentPosts = newestPosts.slice(0, DEFAULT_RECENT_POSTS_COUNT);

  const siteFeatured = featuredItem
    ? {
        id: featuredItem.id,
        slug: featuredItem.slug,
        type: featuredItem.type,
        eyebrow,
      }
    : null;

  return {
    mode,
    eyebrow,
    cta_label: ctaLabel,
    focal_point: focalPoint,
    featured_id: featuredId,
    featured_item: featuredItem,
    site_featured: siteFeatured,
    virtual_rooms: virtualRooms,
    recent_posts: recentPosts,
  };
}
