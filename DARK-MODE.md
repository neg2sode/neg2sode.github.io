# Dark mode on a static site — what we learned

Notes from building the two palettes for **neg2sode.github.io** (Vite + React, hash-routed SPA on GitHub Pages).
No build tooling does dark mode for you: it is a handful of declarations plus one honest decision about who
owns the colours — the site, or the reader's browser extension.

---

## 1. The recipe in one screen

**HTML `<head>`**

```html
<!-- Two palettes: day (white) is the base, night is picked by the system. -->
<meta name="color-scheme" content="light dark" />
<meta name="supported-color-schemes" content="light dark" />
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#1d1d1d" media="(prefers-color-scheme: dark)" />
```

**CSS**

```css
:root {
  /* Day palette is the DEFAULT. */
  --bg: #ffffff;
  --bg-raised: #f6f6f6;
  --bg-sunken: #ededed;
  --fg: #161616;
  --muted: #5f5f5f;
  --line: #e5e5e5;
  --accent: #067a6b;        /* 5.2:1 on white */

  /* Declare support for BOTH schemes — do not force one value. */
  color-scheme: light dark;
  background: var(--bg);
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #1d1d1d;
    --bg-raised: #232323;
    --bg-sunken: #161616;
    --fg: #e8e8e8;
    --muted: #b1b1b1;
    --line: #303030;
    --accent: #03bfa5;      /* 7.5:1 on rgb(29,29,29) */
  }
}
```

**Pre-JS paint** (inline `<style>` in `<head>`, same media split, no flash of the wrong colour)

```html
<style>
  html { background: #ffffff; }
  @media (prefers-color-scheme: dark) { html { background: #1d1d1d; } }
</style>
```

**Everything else reads the variables** — text, surfaces, borders, links, `::selection` (`var(--fg)` on
`var(--bg)` flips by itself), focus rings, form accents. If a component hard-codes `#fff` or `#000`, it will
be wrong in one of the two palettes.

---

## 2. The one structural rule we would keep forever

> **Light palette on `:root`, dark palette inside `@media (prefers-color-scheme: dark)`.**

We first shipped the opposite ("dark is the default, light is the override"). It renders fine, but it is the
wrong shape for anything that inspects the page:

- CSS scanners look for a `prefers-color-scheme: dark` block as the sign that a site ships its own dark theme;
- with the inverted structure there is no such block — only `prefers-color-scheme: light` — so a tool can
  conclude "this site only knows light" and paint its own dark mode on top;
- and forcing `color-scheme: dark` inside the default palette means the computed value is a single scheme
  (`light` in day mode) instead of "both are supported".

Dark as the default *looks* more dramatic, but it is a worse signal. Light-base + dark-media is both the
standard pattern and the one extensions recognise.

---

## 3. Who owns the colours: you, or the extension?

There are three workable positions. Pick one deliberately.

| Position | What you ship | What the reader sees |
| --- | --- | --- |
| **Site owns both** (ours) | Two palettes + `color-scheme: light dark` | Your design in both schemes; extensions should step aside |
| **Site is dark only** | One dark palette, no light mode | Dark always; extensions must be told to stay out |
| **Site is light only** | No dark support | Browser/extension decides; your light design gets repainted |

Once you own both palettes, the remaining problem is **extensions that repaint anyway** (double dark). They
are not standardised, and each one has its own switch.

### 3.1 Dark Reader — `darkreader-lock`

Dark Reader's documented opt-out is a meta tag ([CONTRIBUTING](https://github.com/darkreader/darkreader/blob/main/CONTRIBUTING.md#disabling-dark-reader-on-your-site)):

```html
<meta name="darkreader-lock" />
```

**Do not ship it statically.** It is an unconditional switch: with it present, Dark Reader is disabled on the
page in *every* scheme — including day mode, where a reader with Dark Reader wanted a dark page and got your
white one. That is how we found it: a light-mode reader complained "the extension doesn't work here".

What we do instead: add the lock **only when our own night palette is already on screen**, using the
documented dynamic form.

```html
<script>
  (function () {
    var lock = document.createElement('meta');
    lock.name = 'darkreader-lock';
    var mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
    function sync() {
      var wantLock = mq ? mq.matches : false;
      if (wantLock && !lock.isConnected) document.head.appendChild(lock);
      else if (!wantLock && lock.isConnected) lock.remove();
    }
    sync();
    if (mq && mq.addEventListener) mq.addEventListener('change', sync);
  })();
</script>
```

| Reader's OS | Our page | Lock | Result |
| --- | --- | --- | --- |
| Dark | already `rgb(29,29,29)` | present | extension leaves it alone |
| Light | white | absent | extension may darken it |

The script lives in `<head>` and runs during parsing, so the meta exists before the first paint that Dark
Reader inspects.

### 3.2 Noir (Safari) — no lock, only signals

Noir has no public "lock" tag. Its [FAQ](https://getnoir.app/faq) describes an **Ignore Built-In Dark Mode**
setting that exists precisely because the app tries to detect whether a site already has a dark mode (and
sometimes guesses wrong). The detection is not documented, so the practical approach is to give it every
standard signal at once:

1. `<meta name="color-scheme" content="light dark">` (+ the legacy `supported-color-schemes`);
2. `:root { color-scheme: light dark }` — a computed value that names **both** schemes;
3. a real `@media (prefers-color-scheme: dark)` block that changes colours (the section 2 shape).

With those three in place Noir stopped double-darkening this site. If a given extension still insists, its
per-site **Off** is the only reliable escape hatch — you cannot negotiate with an undocumented heuristic.

---

## 4. Things that bit us (and the fix)

1. **Static `darkreader-lock`** — disabled the extension in both schemes. Fix: conditional lock (§3.1).
2. **Dark-default CSS** — read as "no built-in dark mode" by sniffing tools. Fix: light base + dark media.
3. **`color-scheme` forced per mode** (`dark` in night, `light` in day) — declares one scheme, not support for
   both. Fix: `color-scheme: light dark` in `:root`, never overridden.
4. **White flash before JS** — the SPA painted white for a frame on a dark system. Fix: inline pre-paint style
   that repeats the same media split.
5. **Hard-coded colours in components** — one `#fff` on a badge stayed white in night mode. Fix: grep for hex
   values in the component layer; only the palette block may contain colours.
6. **Native controls** — audio players and scrollbars looked out of place. Fix: `color-scheme` on `:root`
   (that property is what styles form controls and scrollbars).
7. **Selection** — a hard-coded `::selection` looked inverted-but-wrong in one palette. Fix: `var(--fg)` /
   `var(--bg)` so it flips with the palette.
8. **Images** — photos and screenshots keep their own colours; never invert them. Give them a `--bg-sunken`
   well so a bright screenshot does not glare in night mode.
9. **Grep-verifying the built CSS** — minifiers rewrite media queries (`min-width: 1020px` becomes
   `width>=1020px` in Lightning CSS), so string searches of `dist/` give false negatives. Verify in the
   browser, not in the file.
10. **Testing only one scheme** — the day palette silently broke twice. Fix: run the suite twice, once per
    `colorScheme` (see §5).

---

## 5. How we test it (Playwright)

Playwright emulates the media feature per context, so the whole suite can run in one scheme and the palette
assertions run in the other.

```ts
// playwright.config.ts — night is the default for the suite
use: { colorScheme: 'dark' }

test('night palette', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(29, 29, 29)');
});

test.describe('day mode', () => {
  test.use({ colorScheme: 'light' });

  test('white page, deeper accent, both schemes declared', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(page.locator('.site-nav a').first()).toHaveCSS('color', 'rgb(6, 122, 107)');
    const scheme = await page.evaluate(
      () => getComputedStyle(document.documentElement).colorScheme,
    );
    expect(scheme).toContain('light');
    expect(scheme).toContain('dark');
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'light dark');
  });
});

test('extension lock follows the scheme', async ({ page }) => {
  await page.goto('/');
  // dark context (suite default): lock present
  await expect(page.locator('meta[name="darkreader-lock"]')).toHaveCount(1);
});
```

Two details worth copying:

- **Neutrality check** — walk every element and assert that every opaque background has `R = G = B`, so a
  tinted surface (green/blue cast) fails the suite:

  ```ts
  const offenders = await page.evaluate(() =>
    [...document.querySelectorAll('*')]
      .map((el) => getComputedStyle(el).backgroundColor)
      .map((bg) => bg.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/))
      .filter((m) => m && (m[4] === undefined || Number(m[4]) > 0))
      .filter((m) => !(m![1] === m![2] && m![2] === m![3]))
      .map((m) => m![0]),
  );
  expect(offenders).toEqual([]);
  ```

- **Lock presence/absence** needs both contexts; a static meta passes one and fails the other, which is
  exactly the bug we wanted to prevent from coming back.

---

## 6. Checklist for a new page or a new site

- [ ] Palette block: day in `:root`, night in `@media (prefers-color-scheme: dark)`, `color-scheme: light dark`.
- [ ] `<meta name="color-scheme" content="light dark">` (+ `supported-color-schemes`), two `theme-color` metas.
- [ ] Inline pre-paint background with the same media split.
- [ ] No `#hex` outside the palette block; every colour goes through a variable.
- [ ] `::selection`, focus rings, borders use variables.
- [ ] Images/video sit on `--bg-sunken`, never inverted.
- [ ] If you want extensions to leave you alone: conditional `darkreader-lock` (§3.1) and the three Noir
      signals (§3.2).
- [ ] Suite runs in both schemes; asserts background, one accent colour, and `color-scheme` naming both.
- [ ] Check the real extensions, on the real device. Their heuristics are the only source of truth.

---

*Written 2026-11-27, after shipping the day palette, the conditional Dark Reader lock and the Noir-friendly
palette structure on neg2sode.github.io.*
