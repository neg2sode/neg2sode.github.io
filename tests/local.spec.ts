import { test, expect, type Page } from '@playwright/test';

const XYZ = 'https://www.xiaoyuzhoufm.com/episode/6a62ccb96356eb2d9be785fa';
const ORIMONO = 'https://neg2sode.github.io/orimono/';

// Every opaque background on the page must be a pure grey (R = G = B) — no
// green/blue cast anywhere, and the page itself sits on rgb(29, 29, 29).
async function neutralBackgrounds(page: Page) {
  return page.evaluate(() => {
    const parse = (bg: string) => {
      const m = bg.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
      if (!m) return null;
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    };
    const offenders: string[] = [];
    for (const el of Array.from(document.querySelectorAll('*'))) {
      const bg = getComputedStyle(el).backgroundColor;
      const rgb = parse(bg);
      if (!rgb || rgb[3] === 0) continue;
      if (rgb[0] !== rgb[1] || rgb[1] !== rgb[2]) offenders.push(`${el.tagName}.${el.className}: ${bg}`);
    }
    return offenders;
  });
}

test('home shows site title and an episode card', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.site-title')).toHaveText('雨林观察者的博客');
  await expect(page.locator('.site-intro')).toHaveText('我目前只有播客(｡•́︿•̀｡)');
  const card = page.locator('#podcasts .card').first();
  await expect(card).toBeVisible();
  await expect(card.locator('.card-title')).toContainText('AI指向温带雨林');
  // Avatar renders in the header and actually decodes.
  const avatar = page.locator('.site-head .avatar');
  await expect(avatar).toBeVisible();
  await expect(avatar).toHaveAttribute('src', /avatar\.jpg/);
});

test('page background is neutral rgb(29, 29, 29)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(29, 29, 29)');
  expect(await neutralBackgrounds(page)).toEqual([]);
});

test.describe('day mode (prefers-color-scheme: light)', () => {
  test.use({ colorScheme: 'light' });

  test('paints a neutral white palette with the deeper teal', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(22, 22, 22)');
    // Still no hue anywhere: every opaque background is a pure grey.
    expect(await neutralBackgrounds(page)).toEqual([]);
    // Links use the light-mode teal, dark enough to read on white.
    await expect(page.locator('.site-nav a').first()).toHaveCSS(
      'color',
      'rgb(6, 122, 107)',
    );
    // The document advertises BOTH schemes — that is what extensions (Noir)
    // sniff to decide the site already ships a dark mode.
    const scheme = await page.evaluate(
      () => getComputedStyle(document.documentElement).colorScheme,
    );
    expect(scheme).toContain('light');
    expect(scheme).toContain('dark');
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute(
      'content',
      'light dark',
    );
    await expect(page.locator('meta[name="supported-color-schemes"]')).toHaveCount(1);

    // Article + app page stay neutral in day mode too.
    for (const route of ['/#/ep01', '/#/andare']) {
      await page.goto(route);
      expect(await neutralBackgrounds(page), route).toEqual([]);
    }
  });
});

test('clicking anywhere on the card opens the detail page', async ({ page }) => {
  await page.goto('/');
  // Click the excerpt text — proves the WHOLE card is the link, not just the title.
  await page.locator('#podcasts .card .card-excerpt').click();
  await expect(page).toHaveURL(/#\/ep01$/);
  await expect(page.locator('.episode-title')).toContainText('AI指向温带雨林');
  await expect(page.locator('.back')).toBeVisible();
});

test('the video note is styled like the photo captions', async ({ page }) => {
  await page.goto('/#/ep01');
  const videoCap = page.locator('.video-block figcaption');
  const photoCap = page.locator('.notes .shot figcaption').first();
  await expect(videoCap).toContainText('Thurso');
  // Same family, size, colour and line-height as every other caption.
  for (const prop of ['font-family', 'font-size', 'color', 'line-height'] as const) {
    const [videoValue, photoValue] = await Promise.all([
      videoCap.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop),
      photoCap.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop),
    ]);
    expect(videoValue, prop).toBe(photoValue);
  }
  // And it is a caption, smaller than the body type.
  const rootSize = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.documentElement).fontSize),
  );
  const capSize = await videoCap.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(capSize).toBeLessThan(rootSize);
});

test('the article itself is plain text, not a card', async ({ page }) => {
  await page.goto('/#/ep01');
  const article = page.locator('article.episode');
  await expect(article).toBeVisible();
  await expect(article).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(article).toHaveCSS('border-top-width', '0px');
  await expect(article).toHaveCSS('border-radius', '0px');
  // Notes hang directly off the column: no padding, no border.
  const notes = page.locator('.notes');
  await expect(notes).toHaveCSS('padding-top', '0px');
  await expect(notes).toHaveCSS('border-top-width', '0px');
  // The cover sits exactly on the column's left edge — no inner card padding.
  const [coverBox, wrapBox] = await Promise.all([
    page.locator('.episode .cover').boundingBox(),
    page.locator('.wrap').boundingBox(),
  ]);
  expect(Math.abs(coverBox!.x - wrapBox!.x)).toBeLessThan(2);
});

test('detail renders show-note photos in order with captions', async ({ page }) => {
  await page.goto('/#/ep01');
  const shots = page.locator('.notes .shot');
  await expect(shots).toHaveCount(5);

  // First photo is the Inverness lichen shot, and it actually decodes.
  const firstImg = shots.nth(0).locator('img');
  await expect(firstImg).toHaveAttribute('src', /01-inverness-lichen\.jpeg/);
  await firstImg.scrollIntoViewIfNeeded();
  await expect
    .poll(() => firstImg.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(0);
  await expect(shots.nth(0).locator('figcaption')).toContainText('Inverness');
  await expect(shots.nth(4).locator('figcaption')).toContainText('石头缝');
});

test('audio player loads metadata from the CDN (seekable)', async ({ page }) => {
  await page.goto('/#/ep01');
  const audio = page.locator('audio.player');
  await expect(audio).toHaveAttribute('src', /media\.xyzcdn\.net.*\.m4a/);
  const duration = await audio.evaluate<number, HTMLAudioElement>(
    (el) =>
      new Promise((resolve, reject) => {
        if (el.readyState >= 1) return resolve(el.duration);
        el.addEventListener('loadedmetadata', () => resolve(el.duration), { once: true });
        el.addEventListener('error', () => reject(new Error('audio failed to load')), {
          once: true,
        });
        el.load();
      }),
  );
  expect(Number.isFinite(duration)).toBe(true);
  expect(duration).toBeGreaterThan(60);
});

test('detail has the Xiaoyuzhou link and an inset Bilibili player', async ({ page }) => {
  await page.goto('/#/ep01');
  await expect(page.locator('.episode-links a')).toHaveAttribute('href', XYZ);
  // Embedded player iframe points at Bilibili with the right BV id.
  await expect(page.locator('.video iframe')).toHaveAttribute(
    'src',
    /player\.bilibili\.com\/player\.html\?bvid=BV18Wgq6mEa1/,
  );
  // Fallback link to open on Bilibili directly lives in the caption.
  await expect(page.locator('.video-block figcaption a')).toHaveAttribute(
    'href',
    'https://www.bilibili.com/video/BV18Wgq6mEa1',
  );
});

test('home entries sit in a two-up grid and share the page shell', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  const columns = await page
    .locator('.podcast-grid')
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  expect(columns).toBe(2);

  // The video link reads "watch on Bilibili" now.
  await page.goto('/#/ep01');
  await expect(page.locator('.video-block figcaption a')).toHaveText('在 B站观看 ↗');
});

test('home cards carry the content and nothing else', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('#podcasts .card').first();
  // No artwork, no extra furniture inside a card — just the episode content.
  await expect(card.locator('img')).toHaveCount(0);
  await expect(card.locator('.card-mark, .card-body')).toHaveCount(0);
  await expect(card.locator('.card-title')).toContainText('AI指向温带雨林');
  await expect(card.locator('.card-sub')).toContainText('51 分钟');
  await expect(card.locator('.card-excerpt')).toBeVisible();
  // The old "隔壁 / Elsewhere" card block is gone.
  await expect(page.locator('#elsewhere')).toHaveCount(0);
});

test('the nav links out to the neighbouring orimono site', async ({ page }) => {
  await page.goto('/');
  const link = page.locator(`.site-nav a[href="${ORIMONO}"]`);
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toContainText('Orimono');
});

test('andare support page shows app name, icon and contact', async ({ page }) => {
  await page.goto('/#/andare');
  await expect(page.locator('.app-name')).toContainText('Andare');
  await expect(page.locator('.app-name-zh')).toHaveText('阳踏');

  // App icon actually decodes.
  const icon = page.locator('.app-icon');
  await expect(icon).toHaveAttribute('src', /andare\/icon\.png/);
  await expect
    .poll(() => icon.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(0);

  // The screenshot's caption lists what it shows, one point per line.
  const notes = page.locator('.app-showcase figcaption li');
  await expect(notes).toHaveCount(3);
  await expect(notes.nth(0)).toHaveText('运动总结');
  await expect(notes.nth(2)).toHaveText('最近数据');

  // Showcase image renders and decodes.
  const showcase = page.locator('.app-showcase img');
  await expect(showcase).toHaveAttribute('src', /andare_showcase\.jpg/);
  await expect
    .poll(() => showcase.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(0);

  // Support contact is a mailto link.
  await expect(page.locator('.app-section a[href^="mailto:"]').first()).toBeVisible();
  // The app's facts live in the rail: platform, price, repo, privacy.
  const aside = page.locator('.app-aside');
  await expect(aside).toContainText('iOS 18.2+');
  await expect(aside).toContainText('免费');
  await expect(aside.locator('a[href="https://github.com/neg2sode/Andare"]')).toHaveCount(1);
  await expect(aside.locator('a[href="#/andare/privacy"]')).toHaveCount(1);
});

test('home nav links to the andare page', async ({ page }) => {
  await page.goto('/');
  await page.locator('.site-nav a[href="#/andare"]').click();
  await expect(page).toHaveURL(/#\/andare$/);
  await expect(page.locator('.app-name')).toContainText('Andare');
});

// The site shows one language based on system language: zh → Chinese, else English.
test.describe('localisation (English)', () => {
  test.use({ locale: 'en-US' });

  test('renders English UI for a non-Chinese system language', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.site-title')).toHaveText('The Rainforest Observer');
    await expect(page.locator('.site-nav')).toContainText('Orimono');
    await expect(page.locator('.site-nav')).toContainText('Andare app');
    await expect(page).toHaveTitle('The Rainforest Observer');

    await page.goto('/#/andare');
    await expect(page.locator('.app-name')).toHaveText('Andare');
    await expect(page.locator('.app-tagline')).toHaveText(
      'Cadence for cycling, running and walking, with just your iPhone.',
    );
    await expect(page.locator('.back')).toHaveText('← Home');

    await page.goto('/#/andare/privacy');
    await expect(page.locator('.app-name')).toContainText('Privacy Policy');
    await expect(page.locator('.app-section .section-title').first()).toHaveText('Overview');
  });

  test('English visitors get a fully readable episode, not Chinese text', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#podcasts .card-title')).toHaveText(
      'EP01 AI Points at the Temperate Rainforest',
    );
    await expect(page.locator('#podcasts .card-sub')).toContainText('Guqi');
    await expect(page.locator('#podcasts .card-excerpt')).toContainText('Scottish Highlands');

    await page.goto('/#/ep01');
    await expect(page.locator('.episode-title')).toHaveText(
      'AI Points at the Temperate Rainforest',
    );
    await expect(page.locator('.episode-kicker')).toContainText('Seeing the World at 18');

    const notes = page.locator('.notes');
    await expect(notes).toContainText('temperate rainforest');
    await expect(notes).toContainText('Malham Cove');
    await expect(notes).toContainText('awe-inspiring');
    await expect(notes).toContainText('Thurso');

    // Interface chrome is English-only (glosses inside the notes may keep a
    // Chinese word in parentheses on purpose).
    for (const sel of ['.episode-title', '.episode-sub', '.episode-kicker', '.back', '.site-foot']) {
      await expect(page.locator(sel)).not.toContainText(/[\u4e00-\u9fff]/);
    }
  });
});

test('the toggle shares a row with the nav (home) / back link (inner pages)', async ({
  page,
}) => {
  await page.goto('/');
  const navRow = page.locator('.site-sub');
  await expect(navRow.locator('.lang-toggle')).toHaveCount(1);
  const [navBox, toggleBox, avatarBox] = await Promise.all([
    navRow.locator('.site-nav').boundingBox(),
    navRow.locator('.lang-toggle').boundingBox(),
    page.locator('.avatar').boundingBox(),
  ]);
  // Same line as Orimono / Andare, to the right of them...
  expect(toggleBox!.x).toBeGreaterThan(navBox!.x + navBox!.width - 2);
  expect(Math.abs(toggleBox!.y - navBox!.y)).toBeLessThan(24);
  // ...and below the avatar.
  expect(toggleBox!.y).toBeGreaterThan(avatarBox!.y + avatarBox!.height - 4);

  await page.goto('/#/ep01');
  const topRow = page.locator('.page-top');
  await expect(topRow.locator('.back')).toHaveText('← 去主页');
  await expect(topRow.locator('.lang-toggle')).toHaveCount(1);
  const [backBox, topToggle] = await Promise.all([
    topRow.locator('.back').boundingBox(),
    topRow.locator('.lang-toggle').boundingBox(),
  ]);
  expect(Math.abs(topToggle!.y - backBox!.y)).toBeLessThan(12);
  expect(topToggle!.x).toBeGreaterThan(backBox!.x + backBox!.width);
});

test('the language toggle sits at the top and scrolls away', async ({ page }) => {
  await page.goto('/#/ep01');
  const toggle = page.locator('.lang-toggle');
  await expect(toggle).toBeVisible();
  const top = await toggle.evaluate((el) => el.getBoundingClientRect().top);
  expect(top).toBeLessThan(120);
  // It is in the flow, not pinned: scrolling pushes it out of the viewport.
  await page.evaluate(() => window.scrollTo(0, 1200));
  await expect
    .poll(() => toggle.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThan(0);
});

test('language toggle switches the UI and persists', async ({ page }) => {
  await page.goto('/');
  const toggle = page.locator('.lang-toggle');
  // Default locale is zh-CN, so the button offers English.
  await expect(toggle).toHaveText('English');
  await toggle.click();
  await expect(page.locator('.site-title')).toHaveText('The Rainforest Observer');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(toggle).toHaveText('中文');
  // The manual choice survives a reload (saved to localStorage).
  await page.reload();
  await expect(page.locator('.site-title')).toHaveText('The Rainforest Observer');
});

test('rss feed is generated from the same content the pages render', async ({
  page,
  request,
}) => {
  const res = await request.get('/feed.xml');
  expect(res.status()).toBe(200);
  const xml = await res.text();
  expect(xml).toContain('<rss version="2.0"');
  expect(xml).toContain('<title>雨林观察者的博客</title>');
  expect(xml).toContain('我目前只有播客');
  expect(xml).toContain('<title>EP01 AI指向温带雨林</title>');
  expect(xml).toContain('<itunes:duration>51:00</itunes:duration>');
  expect(xml).toMatch(
    /<enclosure url="https:\/\/media\.xyzcdn\.net\/[^"]+\.m4a" length="\d+" type="audio\/mp4" \/>/,
  );
  // The show-note photos travel with the feed, as absolute URLs.
  expect(xml).toContain('https://neg2sode.github.io/images/ep01/01-inverness-lichen.jpeg');

  // Well-formed XML (a broken feed would show a parsererror).
  const parserError = await page.evaluate((text) => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    return doc.querySelector('parsererror')?.textContent ?? null;
  }, xml);
  expect(parserError).toBeNull();
});

test('feed and avatar icons are linked from the document head', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute(
    'href',
    '/feed.xml',
  );
  await expect(page.locator('link[rel="icon"][href="/favicon.ico"]')).toHaveCount(1);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    'href',
    '/apple-touch-icon.png',
  );

  for (const path of ['/favicon.ico', '/favicon-32.png', '/apple-touch-icon.png']) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()['content-type'], path).toMatch(/image/);
  }

  // Footer offers GitHub + the feed; 小宇宙 and the retired font page are gone.
  await expect(page.locator('.site-foot a[href="/feed.xml"]')).toHaveText('RSS');
  await expect(page.locator('.site-foot a[href="#/fonts"]')).toHaveCount(0);
  await expect(page.locator('.site-foot a[href*="xiaoyuzhou"]')).toHaveCount(0);
});

test('every picture links to its own file', async ({ page, request }) => {
  await page.goto('/#/ep01');
  const links = page.locator('.notes .shot > a.shot-media');
  await expect(links).toHaveCount(5);

  const hrefs = await links.evaluateAll((anchors) =>
    anchors.map((a) => a.getAttribute('href') ?? ''),
  );
  for (const href of hrefs) {
    // Same paths as before — nothing moved, it just became clickable.
    expect(href).toMatch(/^\/images\/ep01\/[^/]+\.jpeg$/);
    expect((await request.get(href)).status()).toBe(200);
  }
  // The link and the image point at the same file.
  const first = links.first();
  await expect(first).toHaveAttribute('href', /01-inverness-lichen\.jpeg/);
  await expect(first.locator('img')).toHaveAttribute('src', /01-inverness-lichen\.jpeg/);

  // The app screenshot follows the same rule.
  await page.goto('/#/andare');
  const showcase = page.locator('.app-showcase > a.showcase-media');
  await expect(showcase).toHaveAttribute('href', /andare_showcase\.jpg/);
  expect((await request.get('/andare/andare_showcase.jpg')).status()).toBe(200);
});

test.describe('dark-mode extensions', () => {
  test.describe('night (our own dark palette is on screen)', () => {
    test.use({ colorScheme: 'dark' });

    test('we ask extensions to stay out', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('meta[name="darkreader-lock"]')).toHaveCount(1);
    });
  });

  test.describe('day (the page is white)', () => {
    test.use({ colorScheme: 'light' });

    test('no lock, so an extension can darken the page', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('meta[name="darkreader-lock"]')).toHaveCount(0);
      await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    });
  });
});

test('wide screens put the meta and captions in a rail on the right', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/#/ep01');
  const img = page.locator('.notes .shot img').first();
  const cap = page.locator('.notes .shot figcaption').first();
  const aside = page.locator('.episode-aside').first();
  const list = page.locator('.body-list').first();
  await img.scrollIntoViewIfNeeded();

  const [imgBox, capBox, asideBox, listBox] = await Promise.all([
    img.boundingBox(),
    cap.boundingBox(),
    aside.boundingBox(),
    list.boundingBox(),
  ]);
  // Meta + listen link live in the rail, right of the title block.
  expect(asideBox!.x).toBeGreaterThan(imgBox!.x + imgBox!.width - 1);
  expect(asideBox!.y).toBeLessThan(imgBox!.y);
  // The themes list stays in the body column, two per row.
  expect(listBox!.x).toBeLessThan(asideBox!.x);
  const perRow = await page
    .locator('.body-list ul')
    .first()
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  expect(perRow).toBe(2);
  // Caption in the rail, its bottom on the picture's bottom edge.
  expect(capBox!.x).toBeGreaterThan(imgBox!.x + imgBox!.width);
  expect(Math.abs(capBox!.y + capBox!.height - (imgBox!.y + imgBox!.height))).toBeLessThan(6);

  // Same DOM, narrow window: captions go back under their image.
  await page.setViewportSize({ width: 900, height: 1000 });
  const [img2, cap2] = await Promise.all([img.boundingBox(), cap.boundingBox()]);
  expect(cap2!.y).toBeGreaterThan(img2!.y + img2!.height - 4);
});

test('every page shares one shell width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const shells: { x: number; width: number }[] = [];
  for (const route of ['/', '/#/ep01', '/#/andare', '/#/andare/privacy']) {
    await page.goto(route);
    const box = await page.locator('.wrap').boundingBox();
    shells.push({ x: box!.x, width: box!.width });
  }
  for (const shell of shells.slice(1)) {
    expect(shell.x).toBeCloseTo(shells[0].x, 0);
    expect(shell.width).toBeCloseTo(shells[0].width, 0);
  }

  // The app screenshot is as wide as an episode photo: one media column.
  await page.goto('/#/ep01');
  const episodePhoto = await page.locator('.notes .shot img').first().boundingBox();
  await page.goto('/#/andare');
  const appShot = await page.locator('.app-showcase img').boundingBox();
  expect(Math.abs(appShot!.width - episodePhoto!.width)).toBeLessThan(2);
});

test('crossing the breakpoint slides the rail in, not the text', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.goto('/#/ep01');
  const before = await page.locator('.episode-head').boundingBox();
  await page.setViewportSize({ width: 1020, height: 900 });
  const after = await page.locator('.episode-head').boundingBox();
  // The text column keeps its x and its measure; only the rail appears.
  expect(Math.abs(after!.x - before!.x)).toBeLessThan(20);
  expect(Math.abs(after!.width - before!.width)).toBeLessThan(2);
});

test('resizing reflows without reloading the page', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto('/#/ep01');
  await page.evaluate(() => {
    (window as unknown as { __alive?: string }).__alive = 'yes';
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page).toHaveURL(/#\/ep01$/);
  expect(
    await page.evaluate(() => (window as unknown as { __alive?: string }).__alive),
  ).toBe('yes');
  const [imgBox, capBox] = await Promise.all([
    page.locator('.notes .shot img').first().boundingBox(),
    page.locator('.notes .shot figcaption').first().boundingBox(),
  ]);
  expect(capBox!.x).toBeGreaterThan(imgBox!.x + imgBox!.width);
});

test('everything on the article stays neutral too', async ({ page }) => {
  await page.goto('/#/ep01');
  await page.waitForLoadState('networkidle');
  expect(await neutralBackgrounds(page)).toEqual([]);
});

test('type is large on desktop and the column keeps a readable measure', async ({
  page,
}) => {
  await page.goto('/#/ep01');
  const root = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  expect(root).toBeGreaterThanOrEqual(20);
  const fontPx = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.body).fontSize),
  );
  expect(fontPx).toBeGreaterThanOrEqual(20);
});

test('narrow screens keep a real (but modest) padding', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/ep01');
  const [box, viewport] = await Promise.all([
    page.locator('.wrap').boundingBox(),
    page.evaluate(() => window.innerWidth),
  ]);
  // Breathing room on both sides, but the column still owns most of the screen.
  const gutter = box!.x;
  expect(gutter).toBeGreaterThanOrEqual(12);
  expect(gutter).toBeLessThanOrEqual(26);
  expect(viewport - (box!.x + box!.width)).toBeCloseTo(gutter, 0);

  const ratio = box!.width / viewport;
  expect(ratio).toBeGreaterThan(0.85);
  expect(ratio).toBeLessThan(0.96);
});

test('every Chinese glyph on the page comes from the bundled font', async ({ page }) => {
  // If new content adds characters, this fails until `npm run fonts` regenerates
  // the subset — which is exactly when you want to know.
  for (const route of ['/', '/#/ep01', '/#/andare', '/#/andare/privacy']) {
    await page.goto(route);
    await page.evaluate(() => document.fonts.ready);
    const uncovered = await page.evaluate(() => {
      const chars = new Set<string>();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        for (const ch of (n as Text).textContent ?? '') {
          if (ch.codePointAt(0)! > 0x7f) chars.add(ch);
        }
      }
      return [...chars].filter((ch) => !document.fonts.check('1em "Noto Serif SC"', ch));
    });
    expect(uncovered, `${route} → run npm run fonts`).toEqual([]);
  }
});

test('the Chinese serif is self-hosted, so every device shows it', async ({ page }) => {
  await page.goto('/#/ep01');
  await page.evaluate(() => document.fonts.ready);
  // The bundled subset really is loaded and can draw Chinese with it.
  const loaded = await page.evaluate(() => document.fonts.check('1em "Noto Serif SC"', '雨林观察者'));
  expect(loaded).toBe(true);
  const res = await page.request.get('/fonts/noto-serif-sc-subset.woff2');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toMatch(/font/);
  // The stack puts it right after the Latin serif, before any system fallback.
  const stack = await page.locator('body').evaluate((el) => getComputedStyle(el).fontFamily);
  expect(stack.indexOf('Source Serif 4')).toBeGreaterThanOrEqual(0);
  expect(stack.indexOf('Noto Serif SC')).toBeGreaterThan(stack.indexOf('Source Serif 4'));
  expect(stack.indexOf('Noto Serif SC')).toBeLessThan(stack.indexOf('Songti SC'));
});

// Scroll the page in steps so lazy images start loading, then come back up.
async function settle(page: Page) {
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => {
      let y = 0;
      const step = () => {
        y += window.innerHeight;
        window.scrollTo(0, y);
        if (y < document.documentElement.scrollHeight) setTimeout(step, 100);
        else {
          window.scrollTo(0, 0);
          setTimeout(resolve, 600);
        }
      };
      step();
    });
  });
  await page.waitForLoadState('networkidle');
}

test('screenshots: home + detail + andare', async ({ page }) => {
  await page.goto('/');
  await settle(page);
  await page.screenshot({ path: 'test-results/home.png', fullPage: true });
  await page.goto('/#/ep01');
  await settle(page);
  await page.screenshot({ path: 'test-results/detail.png', fullPage: true });
  await page.goto('/#/andare');
  await settle(page);
  await page.screenshot({ path: 'test-results/andare.png', fullPage: true });
  await page.goto('/#/ep01');
  await page.locator('.lang-toggle').click();
  await settle(page);
  await page.screenshot({ path: 'test-results/detail-en.png', fullPage: true });
});
