import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const KEY_ROUTES = [
  { path: '/', name: 'Homepage' },
  { path: '/blog/', name: 'Blog index' },
  { path: '/about', name: 'About page' },
  { path: '/contact', name: 'Contact page' },
  { path: '/project/crimson-carpet', name: 'Project detail (single)' },
  { path: '/project/japan-cherry-blossom', name: 'Project detail (gallery)' },
];

function collectRuntimeErrors(page) {
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore third-party network errors (e.g. GA/Fonts if offline)
      if (!/googletagmanager|google-analytics|fonts\.googleapis/i.test(text)) {
        consoleErrors.push(text);
      }
    }
  });
  return { pageErrors, consoleErrors };
}

test.describe('Core routes & runtime health', () => {
  for (const route of KEY_ROUTES) {
    test(`${route.name} (${route.path}) loads cleanly with decoded images`, async ({ page }) => {
      const { pageErrors, consoleErrors } = collectRuntimeErrors(page);

      const response = await page.goto(route.path, { waitUntil: 'load' });
      expect(response?.status()).toBe(200);
      await expect(page).toHaveTitle(/H\.K\. Vision/i);

      // Ensure body becomes visible (important while body.loading exists, and after removal)
      await expect(page.locator('.page')).toBeVisible();

      // Verify above-the-fold / eager images decode cleanly
      const brokenImages = await page.evaluate(() => {
        return Array.from(document.querySelectorAll('img[src]'))
          .filter((img) => img.complete && img.naturalWidth === 0)
          .map((img) => img.getAttribute('src'));
      });
      expect(brokenImages, `Broken images on ${route.path}`).toEqual([]);

      expect(pageErrors, `Uncaught page errors on ${route.path}`).toEqual([]);
      expect(consoleErrors, `Console errors on ${route.path}`).toEqual([]);
    });
  }
});

test.describe('Responsive layout & navigation', () => {
  test('Desktop (1280x800) has no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/', { waitUntil: 'load' });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('Mobile (390x844) has no horizontal overflow and menu toggles cleanly', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'load' });

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);

    // Mobile cards should be single-column with visible titles (#193)
    const firstCard = page.locator('.portfolio-item').first();
    const cardBox = await firstCard.boundingBox();
    expect(cardBox.width).toBeGreaterThan(340);
    await expect(firstCard.locator('.portfolio-item__title')).toBeVisible();

    const toggle = page.locator('.js-menu-toggle');
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(page.locator('body')).toHaveClass(/menu--open/);
    await toggle.click();
    await expect(page.locator('body')).not.toHaveClass(/menu--open/);
  });

  test('Responsive grid adapts across tablet (2 cols) and wide desktop (3 cols) with gradient scrim (#193)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto('/', { waitUntil: 'load' });
    const wrap1024 = await page.locator('.portfolio-wrap').boundingBox();
    const card1024 = await page.locator('.portfolio-item').first().boundingBox();
    expect(card1024.width / wrap1024.width).toBeCloseTo(0.5, 1);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'load' });
    const wrap1440 = await page.locator('.portfolio-wrap').boundingBox();
    const card1440 = await page.locator('.portfolio-item').first().boundingBox();
    expect(card1440.width / wrap1440.width).toBeCloseTo(1 / 3, 1);

    const bg = await page.locator('.portfolio-item__content').first().evaluate(
      (el) => getComputedStyle(el).backgroundImage
    );
    expect(bg).toContain('linear-gradient');

    // Blog index keeps titles & dates visible without hovering
    await page.goto('/blog/', { waitUntil: 'load' });
    await expect(page.locator('.blog-post__title').first()).toBeVisible();
    await expect(page.locator('.blog-post__subtitle').first()).toBeVisible();
  });

  test('Uses native navigation with Cross-Document View Transitions instead of ajax_loading (#194)', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    await expect(page.locator('body')).not.toHaveClass(/ajax-loading/);
    await expect(page.locator('.page-loader')).toHaveCount(0);

    // Clicking nav link performs real browser navigation and highlights active link
    await Promise.all([
      page.waitForURL('**/blog/'),
      page.locator('.menu__list__item__link', { hasText: 'Blog' }).click(),
    ]);
    await expect(page.locator('.menu__list__item__link.active-link')).toHaveText('Blog');

    // Compiled stylesheet opts into Cross-Document View Transitions with reduced-motion guard
    const cssRes = await page.request.get('/css/style.css');
    const css = await cssRes.text();
    expect(css).toContain('prefers-reduced-motion: no-preference');
    expect(css).toContain('@view-transition');
    expect(css).toMatch(/navigation\s*:\s*auto/);
  });
});

test.describe('Color schemes & gallery interaction', () => {
  test('Declares color-scheme: light dark and applies obsidian dark palette (#192)', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/', { waitUntil: 'load' });

    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'light dark');

    const darkStyles = await page.evaluate(() => ({
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      bodyBg: getComputedStyle(document.body).backgroundColor,
    }));
    expect(darkStyles.colorScheme).toContain('light dark');
    expect(darkStyles.bodyBg).toBe('rgb(14, 15, 17)');

    await page.emulateMedia({ colorScheme: 'light' });
    const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(lightBg).toBe('rgb(255, 255, 255)');
  });

  for (const scheme of ['light', 'dark']) {
    test(`Homepage renders cleanly in ${scheme} mode`, async ({ page }) => {
      const { pageErrors } = collectRuntimeErrors(page);
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/', { waitUntil: 'load' });
      await expect(page.locator('.portfolio-item').first()).toBeVisible();
      expect(pageErrors).toEqual([]);
    });
  }

  test('Project gallery initializes and opens native <dialog> lightbox with keyboard nav (#197)', async ({ page }) => {
    await page.goto('/project/japan-cherry-blossom', { waitUntil: 'load' });
    // Zero jQuery loaded
    expect(await page.evaluate(() => typeof window.jQuery)).toBe('undefined');

    const gallery = page.locator('.gallery').first();
    await expect(gallery).toHaveClass(/gallery--on/);
    const triggers = gallery.locator('button.lightbox-trigger');
    const count = await triggers.count();
    expect(count).toBeGreaterThan(1);

    // Click first gallery photo -> opens native modal <dialog closedby="any">
    await triggers.first().click();
    const dialog = page.locator('dialog#photo-lightbox');
    await expect(dialog).toHaveAttribute('closedby', 'any');
    await expect(dialog).toHaveJSProperty('open', true);
    await expect(dialog.locator('.lightbox__counter')).toHaveText(`1 / ${count}`);

    // ArrowRight advances slide, Escape closes modal
    await page.keyboard.press('ArrowRight');
    await expect(dialog.locator('.lightbox__counter')).toHaveText(`2 / ${count}`);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveJSProperty('open', false);
  });

  test('Project page renders EXIF pills, Prev/Next nav, and hero photo lightbox (#197)', async ({ page }) => {
    await page.goto('/project/crimson-carpet', { waitUntil: 'load' });
    expect(await page.locator('.exif-pill').count()).toBeGreaterThanOrEqual(3);
    const navCount = await page.locator('nav.project-nav a.project-nav__link').count();
    expect(navCount).toBeGreaterThanOrEqual(1);
    expect(navCount).toBeLessThanOrEqual(2);

    // Clicking hero photo opens native <dialog> lightbox
    await page.locator('.single .image-wrap button.lightbox-trigger').first().click();
    const dialog = page.locator('dialog#photo-lightbox');
    await expect(dialog).toHaveJSProperty('open', true);
    await dialog.locator('.lightbox__close').click();
    await expect(dialog).toHaveJSProperty('open', false);
  });

  test('Portrait photos fit comfortably within desktop viewport height while preserving aspect ratio', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/project/pure-joy', { waitUntil: 'load' });
    const metrics = await page.locator('.single .image-wrap img').first().evaluate((img) => {
      const rect = img.getBoundingClientRect();
      return {
        width: rect.width,
        height: rect.height,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
      };
    });
    expect(metrics.height).toBeLessThanOrEqual(900 * 0.8);
    expect(metrics.width).toBeGreaterThan(300);
    const renderedRatio = metrics.width / metrics.height;
    const naturalRatio = metrics.naturalWidth / metrics.naturalHeight;
    expect(renderedRatio).toBeCloseTo(naturalRatio, 2);
  });

  test('Single-column gallery renders native CSS scroll-snap carousel (#197)', async ({ page }) => {
    await page.goto('/blog/beacon-of-hope', { waitUntil: 'load' });
    const carousel = page.locator('.gallery--carousel').first();
    await expect(carousel).toHaveAttribute('aria-roledescription', 'carousel');
    const snap = await carousel.locator('.carousel-track').evaluate(
      (el) => getComputedStyle(el).scrollSnapType
    );
    expect(snap).toContain('mandatory');
  });
});

test.describe('Performance & image priority (#191)', () => {
  test('Homepage paints without initial loading gate and applies fetchpriority/lazy loading', async ({ page }) => {
    // Check raw HTML does not ship <body class="loading ...">
    const res = await page.request.get('/');
    const html = await res.text();
    expect(html).not.toMatch(/<body[^>]*\bclass="(?:[^"]*\s)?loading(?:\s|")/);

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.page')).toBeVisible();

    const imgs = page.locator('.portfolio-item__image img');
    const count = await imgs.count();
    expect(count).toBeGreaterThan(2);

    // First 2 above-the-fold images: fetchpriority="high", never loading="lazy"
    for (let i = 0; i < 2; i++) {
      await expect(imgs.nth(i)).toHaveAttribute('fetchpriority', 'high');
      await expect(imgs.nth(i)).not.toHaveAttribute('loading', 'lazy');
    }

    // Remaining below-the-fold images: loading="lazy" + decoding="async", no fetchpriority="low"
    for (let i = 2; i < Math.min(count, 6); i++) {
      await expect(imgs.nth(i)).toHaveAttribute('loading', 'lazy');
      await expect(imgs.nth(i)).toHaveAttribute('decoding', 'async');
      await expect(imgs.nth(i)).not.toHaveAttribute('fetchpriority', 'low');
    }

    // Footer logo uses lazy loading
    await expect(page.locator('.footer__logo__img')).toHaveAttribute('loading', 'lazy');
  });

  test('Serves responsive WebP <picture> sources with explicit width/height (#196)', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    const firstSource = page.locator('.portfolio-item__image picture source[type="image/webp"]').first();
    await expect(firstSource).toHaveAttribute('srcset', /800w.*1600w/);

    const firstImg = page.locator('.portfolio-item__image img').first();
    await expect(firstImg).toHaveAttribute('width', /\d+/);
    await expect(firstImg).toHaveAttribute('height', /\d+/);
    const currentSrc = await firstImg.evaluate((img) => img.currentSrc);
    expect(currentSrc).toMatch(/\.webp$/);
  });

  test('Blog index applies fetchpriority to first 2 posts and lazy loading to the rest', async ({ page }) => {
    await page.goto('/blog/', { waitUntil: 'domcontentloaded' });
    const imgs = page.locator('.blog-post__image img');
    const count = await imgs.count();
    expect(count).toBeGreaterThan(2);

    await expect(imgs.nth(0)).toHaveAttribute('fetchpriority', 'high');
    await expect(imgs.nth(1)).toHaveAttribute('fetchpriority', 'high');
    await expect(imgs.nth(2)).toHaveAttribute('loading', 'lazy');
    await expect(imgs.nth(2)).toHaveAttribute('decoding', 'async');
  });
});

test.describe('Accessibility baseline', () => {
  test('Ships Google Fonts v2 display=swap, inline SVG icons, semantic nav button, <main>, and canonical (#195)', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });

    // No external Font Awesome JS bundles
    await expect(page.locator('script[src*="fontawesome"]')).toHaveCount(0);

    // Inline SVGs render inside social links with accessible labels
    const socialSvgs = page.locator('.socials__item__link svg');
    expect(await socialSvgs.count()).toBeGreaterThanOrEqual(5);

    // Google Fonts v2 with display=swap
    await expect(page.locator('link[href*="fonts.googleapis.com/css2"][href*="display=swap"]')).toHaveCount(1);

    // Semantic landmarks, skip link, and canonical SEO link
    await expect(page.locator('main#main-content')).toHaveCount(1);
    await expect(page.locator('a.skip-link[href="#main-content"]')).toHaveCount(1);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /https:\/\/vision\.hossainkhan\.com\//);
    await expect(page.locator('meta[property="og:url"]')).toHaveCount(1);
    await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute('href', /favicon\.svg$/);
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', /apple-touch-icon\.png$/);
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', /site\.webmanifest$/);
    await expect(page.locator('meta[name="twitter:image"]')).toHaveCount(1);
    await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1);
    const homeLd = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
    const sameAs = homeLd['@graph'].find((n) => n['@type'] === 'Person').sameAs;
    expect(sameAs.length).toBeGreaterThan(0);
    expect(sameAs.every((u) => typeof u === 'string' && u.startsWith('https://'))).toBe(true);

    // Project pages without front-matter description get an auto-generated meta description
    await page.goto('/project/crimson-carpet', { waitUntil: 'load' });
    const projDesc = await page.locator('meta[name="description"]').getAttribute('content');
    expect(projDesc?.trim().length).toBeGreaterThan(20);
    expect(projDesc).not.toMatch(/f:\s*1\.68/);
    await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1);
    await page.goto('/', { waitUntil: 'load' });

    // Mobile menu toggle is a semantic <button> with aria-expanded
    await page.setViewportSize({ width: 390, height: 844 });
    const toggle = page.locator('button.js-menu-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  test('Homepage has no critical accessibility violations', async ({ page }) => {
    await page.goto('/', { waitUntil: 'load' });
    const results = await new AxeBuilder({ page }).analyze();
    const critical = results.violations.filter((v) => v.impact === 'critical');

    if (results.violations.length > 0) {
      console.log(
        'Axe violations summary:',
        results.violations.map((v) => `${v.impact}: ${v.id} (${v.nodes.length} nodes)`)
      );
    }

    expect(critical, 'Critical axe-core violations').toEqual([]);
  });
});
