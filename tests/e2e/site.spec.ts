import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('clearing a failed search resets all feedback', async ({ page }) => {
  await page.goto('/search/');
  const input = page.getByRole('searchbox');
  await input.fill('zzzzzzqwerty');
  await expect(page.locator('#search-empty')).toBeVisible();
  await input.fill('');
  await expect(page.locator('#search-empty')).toBeHidden();
  await expect(page.locator('#search-status')).toHaveText('');
  await expect(page.locator('#search-results li')).toHaveCount(0);
});

test('mobile navigation works without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  await page.goto('/');
  const link = page.locator('#primary-nav').getByRole('link', { name: 'readings' });
  await expect(link).toBeVisible();
  await expect(link).toBeInViewport();
  await link.click();
  await expect(page).toHaveURL(/\/readings\//);
  await context.close();
});

test('readings print mode retains the cover grid', async ({ page }) => {
  await page.goto('/readings/');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.book-card').first()).toBeVisible();
});

test('no unnamed shelf images or serious accessibility violations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/readings/');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(results.violations).toEqual([]);
});

test('main pages fit narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of ['/', '/readings/', '/search/', '/travel/']) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBe(true);
  }
});

test('search finds titles and authors, including books with short notes', async ({ page }) => {
  await page.goto('/search/?q=Stoner');
  await expect(page.locator('#search-results a[href="/readings/stoner/"]')).toBeVisible();
  await page.getByRole('searchbox').fill('John Williams');
  await expect(page.locator('#search-results a[href="/readings/stoner/"]')).toBeVisible();
});

test('search failure offers retry and clearing dismisses the failure', async ({ page }) => {
  await page.route('**/pagefind/pagefind.js', route => route.abort());
  await page.goto('/search/?q=books');
  await expect(page.locator('#search-retry')).toBeVisible();
  await expect(page.locator('#search-results')).toHaveAttribute('aria-busy', 'false');
  await page.getByRole('searchbox').fill('');
  await expect(page.locator('#search-retry')).toBeHidden();
  await expect(page.locator('#search-status')).toHaveText('');
});

test('a cleared query cannot be overwritten by a slow search', async ({ page }) => {
  await page.route('**/pagefind/pagefind.js', async route => {
    await new Promise(resolve => setTimeout(resolve, 300));
    await route.fulfill({ contentType: 'text/javascript', body: `
      export const init = async () => {};
      export const debouncedSearch = async () => {
        await new Promise(resolve => setTimeout(resolve, 100));
        return { results: [] };
      };
    ` });
  });
  await page.goto('/search/');
  await page.getByRole('searchbox').fill('old query');
  await page.getByRole('searchbox').fill('');
  await page.waitForTimeout(600);
  await expect(page.locator('#search-status')).toHaveText('');
  await expect(page.locator('#search-empty')).toBeHidden();
});

test('shelf controls, comma tags, and view switching stay in sync', async ({ page }) => {
  await page.goto('/readings/');
  await expect(page.locator('html')).toHaveAttribute('data-books-ready', 'true');
  const select = page.locator('#tag-select');
  const firstTag = await select.locator('optgroup option').first().getAttribute('value');
  await select.selectOption(firstTag!);
  await expect(page).toHaveURL(/tag=/);
  await page.getByRole('button', { name: 'grid', exact: true }).click();
  await expect(page.getByRole('button', { name: 'grid', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const visible = page.locator('.book-card:visible');
  expect(await visible.count()).toBeGreaterThan(0);
  for (const data of await visible.evaluateAll(elements => elements.map(el => el.getAttribute('data-tags')))) {
    expect(JSON.parse(data!)).toContain(firstTag);
  }
  await page.getByRole('button', { name: 'clear', exact: true }).click();
  await expect(select).toHaveValue('');
  await expect(page).not.toHaveURL(/tag=/);
});

test('menu supports Escape and hidden utility controls are not tab stops', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();
  await expect(page.locator('#back-to-top')).toHaveAttribute('inert', '');
});

test('search and theme work under the generated production CSP', async ({ page, baseURL }) => {
  const { readFile } = await import('node:fs/promises');
  const headers = await readFile('dist/_headers', 'utf8');
  const policy = headers.match(/Content-Security-Policy: (.+)/)![1];
  const violations: string[] = [];
  await page.exposeFunction('reportCspViolation', (directive: string) => violations.push(directive));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', event => {
    (window as unknown as { reportCspViolation: (value: string) => void }).reportCspViolation(event.violatedDirective);
  }));
  // Enforce the full policy on an HTTPS browser origin. Proxy its transport to
  // local HTTP preview, so Safari's upgrade-insecure-requests needs no TLS server.
  const secureOrigin = new URL(baseURL!);
  secureOrigin.protocol = 'https:';
  await page.route(secureOrigin.origin + '/**', async route => {
    const source = new URL(route.request().url());
    source.protocol = 'http:';
    const response = await route.fetch({ url: source.href });
    const headers = { ...response.headers() };
    if (route.request().resourceType() === 'document') headers['content-security-policy'] = policy;
    return route.fulfill({ response, headers });
  });
  await page.goto(new URL('/search/?q=Stoner', secureOrigin).href);
  await expect(page.locator('#search-results a[href="/readings/stoner/"]')).toBeVisible();
  const before = await page.locator('html').getAttribute('data-theme');
  await page.locator('#theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', before === 'dark' ? 'light' : 'dark');
  expect(violations).toEqual([]);
});

test('articles and book pages meet automated accessibility checks in both themes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const path of ['/', '/search/', '/travel/', '/readings/stoner/', '/travel/tbilisi-then-mestia-hike/']) {
    for (const theme of ['light', 'dark']) {
      await page.addInitScript(theme => localStorage.setItem('theme', theme), theme);
      await page.goto(path);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(results.violations, `${path} (${theme})`).toEqual([]);
    }
  }
});

test('filters represent comma-containing tags and a literal all tag', async ({ page }) => {
  await page.goto('/readings/');
  await page.getByRole('button', { name: 'grid', exact: true }).click();
  await page.evaluate(() => {
    const select = document.getElementById('tag-select') as HTMLSelectElement;
    for (const tag of ['history, politics', 'all']) select.add(new Option(tag, tag));
    document.querySelector<HTMLElement>('.book-card')!.dataset.tags = JSON.stringify(['history, politics', 'all']);
  });
  for (const tag of ['history, politics', 'all']) {
    await page.locator('#tag-select').selectOption({ value: tag });
    await expect(page.locator('.book-card:visible')).toHaveCount(1);
  }
});

test('book covers survive a cold-cache framework migration', async ({ page }) => {
  await page.goto('/readings/stoner/');
  const image = page.locator('.book-page-cover img');
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('src', /^\/covers\/.+\.webp$/);
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
});

test('retry recovers from a failed search-module download without reloading', async ({ page }) => {
  let requests = 0;
  await page.route('**/pagefind/pagefind.js*', async route => {
    requests++;
    if (requests === 1) return route.abort();
    return route.fulfill({ contentType: 'text/javascript', body: `
      export const init = async () => {};
      export const debouncedSearch = async () => ({ results: [{ data: async () => ({
        url: '/readings/stoner/', excerpt: 'Recovered search.', meta: { title: 'Stoner' }
      }) }] });
    ` });
  });
  await page.goto('/search/?q=Stoner');
  await expect(page.locator('#search-retry')).toBeVisible();
  await page.locator('#search-retry').click();
  await expect(page.locator('#search-results a[href="/readings/stoner/"]')).toBeVisible();
  await expect(page.locator('#search-retry')).toBeHidden();
  expect(requests).toBe(2);
});

test('switching from shelf to grid keeps the selected book in view', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('books-view', 'shelf'));
  await page.goto('/readings/');
  const href = await page.locator('a.book-card').last().getAttribute('href');
  const slug = href!.split('/').filter(Boolean).at(-1)!;
  await page.goto(`/readings/?book=${encodeURIComponent(slug)}`);
  await expect(page.locator('html')).toHaveAttribute('data-books-ready', 'true');
  await page.getByRole('button', { name: 'grid', exact: true }).click();
  await expect(page.locator(`.book-card[href="${href}"]`)).toBeInViewport();
});

test('every generated content route loads without browser exceptions', async ({ page }) => {
  test.setTimeout(120_000);
  const { readdir } = await import('node:fs/promises');
  const routes = (await readdir('dist', { recursive: true }))
    .filter(file => file.endsWith('.html') && file !== '404.html')
    .map(file => '/' + file.replace(/index\.html$/, ''));
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const route of routes) {
    const response = await page.goto(route);
    expect(response?.status(), route).toBe(200);
    await expect(page.locator('main h1'), route).toHaveCount(1);
    await expect(page.locator('html'), route).toHaveAttribute('data-site-ready', 'true');
  }
  expect(routes.length).toBeGreaterThan(70);
  expect(errors).toEqual([]);
});

test('shelf keyboard navigation opens the focused book', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/readings/');
  await expect(page.locator('html')).toHaveAttribute('data-books-ready', 'true');
  const shelf = page.locator('#shelf');
  const current = shelf.locator('.shelf-book[tabindex="0"]');
  const before = await current.getAttribute('data-slug');
  await current.focus();
  await page.keyboard.press('ArrowRight');
  await expect(current).toBeFocused();
  await expect(current).not.toHaveAttribute('data-slug', before!);
  const href = await current.getAttribute('href');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(href! + '$'));
});

test('theme preference persists across navigation and unknown routes show the 404 page', async ({ page }) => {
  await page.goto('/');
  const before = await page.locator('html').getAttribute('data-theme');
  await page.locator('#theme-toggle').click();
  const next = before === 'dark' ? 'light' : 'dark';
  await page.goto('/projects/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', next);
  const response = await page.goto('/this-route-does-not-exist/');
  expect(response?.status()).toBe(404);
  await expect(page.locator('main h1')).toContainText('404');
  await expect(page.locator('html')).toHaveAttribute('data-theme', next);
});

test('search still works when browser history updates are unavailable', async ({ page }) => {
  await page.addInitScript(() => { history.replaceState = () => { throw new DOMException('History throttled', 'SecurityError'); }; });
  await page.goto('/search/?q=Stoner');
  await expect(page.locator('#search-results a[href="/readings/stoner/"]')).toBeVisible();
  await expect(page.locator('#search-results')).toHaveAttribute('aria-busy', 'false');
});

test('shelf arrow keys retain focus when browser history updates are unavailable', async ({ page }) => {
  await page.addInitScript(() => { history.replaceState = () => { throw new DOMException('History throttled', 'SecurityError'); }; });
  await page.goto('/readings/');
  const current = page.locator('#shelf .shelf-book[tabindex="0"]');
  await current.focus();
  await page.keyboard.press('ArrowRight');
  await expect(current).toBeFocused();
});

test('keyboard search retry returns focus to the query field', async ({ page }) => {
  await page.route('**/pagefind/pagefind.js', route => route.abort());
  await page.goto('/search/?q=books');
  const retry = page.locator('#search-retry');
  await expect(retry).toBeVisible();
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('searchbox')).toBeFocused();
});

test('back-to-top returns keyboard focus to main content', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/readings/');
  await page.getByRole('button', { name: 'grid', exact: true }).click();
  await page.evaluate(() => scrollTo(0, 2000));
  await page.waitForTimeout(100);
  await page.evaluate(() => scrollTo(0, 1500));
  const button = page.locator('#back-to-top');
  await expect(button).not.toHaveAttribute('inert');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await expect(page.locator('#main-content')).toBeFocused();
});

test('printing filtered books does not resurrect hidden sections', async ({ page }) => {
  await page.goto('/readings/');
  const select = page.locator('#tag-select');
  const tag = await select.locator('optgroup option').first().getAttribute('value');
  await select.selectOption(tag!);
  const hidden = page.locator('.books-section[hidden]');
  expect(await hidden.count()).toBeGreaterThan(0);
  await page.emulateMedia({ media: 'print' });
  for (const section of await hidden.all()) await expect(section).toBeHidden();
});

test('loading a tag does not pretend the visitor selected a book', async ({ page }) => {
  await page.goto('/readings/');
  const tag = await page.evaluate(() => {
    const shelf = document.querySelector('#shelf')!;
    const selected = JSON.parse(shelf.querySelector<HTMLElement>('.shelf-book[tabindex="0"]')!.dataset.tags!);
    const available = [...shelf.querySelectorAll<HTMLElement>('.shelf-book')].flatMap(book => JSON.parse(book.dataset.tags!));
    return available.find(value => !selected.includes(value));
  });
  expect(tag).toBeTruthy();
  await page.goto('/readings/?tag=' + encodeURIComponent(tag));
  await expect(page.locator('html')).toHaveAttribute('data-books-ready', 'true');
  expect(new URL(page.url()).searchParams.has('book')).toBe(false);
});

test('native MathML renders without exposing the TeX annotation as prose', async ({ page }) => {
  await page.goto('/');
  await page.locator('main').evaluate(main => {
    const fixture = document.createElement('div');
    fixture.innerHTML = '<math display="block"><semantics><mrow><msup><mi>x</mi><mn>2</mn></msup></mrow><annotation encoding="application/x-tex">x^2</annotation></semantics></math>';
    main.append(fixture);
  });
  await expect(page.locator('math')).toBeVisible();
  await expect(page.locator('math annotation')).toBeHidden();
  expect(await page.locator('math msup').evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(0);
});

test('shelf centering uses final open spacing across filtering and resize', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/readings/');
  await expect(page.locator('html')).toHaveAttribute('data-books-ready', 'true');
  await page.addStyleTag({ content: '#shelf { --book-open-gap: 48px; }' });
  const books = page.locator('#shelf .shelf-book:visible');
  const slug = await books.nth(Math.floor(await books.count() / 2)).getAttribute('data-slug');
  const target = page.locator(`#shelf .shelf-book[data-slug="${slug}"]`);
  await target.click();
  const assertCentered = async () => {
    await expect(target).toHaveClass(/open/);
    await expect(target).toHaveCSS('margin-left', '48px');
    await expect.poll(() => target.evaluate(book => {
      const scroller = book.closest('.shelf')!.querySelector<HTMLElement>('.shelf-scroll')!;
      const rect = book.getBoundingClientRect();
      const container = scroller.getBoundingClientRect();
      const ideal = rect.left - container.left + scroller.scrollLeft + rect.width / 2 - scroller.clientWidth / 2;
      const clamped = Math.min(Math.max(0, ideal), scroller.scrollWidth - scroller.clientWidth);
      return Math.abs(scroller.scrollLeft - clamped);
    })).toBeLessThan(3);
  };
  await assertCentered();
  await page.setViewportSize({ width: 900, height: 800 });
  await assertCentered();
  const tags: string[] = JSON.parse((await target.getAttribute('data-tags'))!);
  const options = await page.locator('#tag-select option').evaluateAll(elements => elements.map(el => (el as HTMLOptionElement).value));
  const tag = tags.find(tag => options.includes(tag));
  expect(tag).toBeTruthy();
  await page.locator('#tag-select').selectOption(tag!);
  if (!(await target.getAttribute('class'))!.split(' ').includes('open')) await target.click();
  await assertCentered();
});

test('no-JavaScript controls stay hidden while navigation and books remain usable', async ({ browser }) => {
  for (const width of [375, 1440]) {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width, height: 900 } });
    const page = await context.newPage();
    await page.goto('/readings/');
    await expect(page.locator('#theme-toggle')).toBeHidden();
    await expect(page.locator('.books-controls')).toBeHidden();
    await expect(page.locator('#primary-nav a').first()).toBeVisible();
    await expect(page.locator('.book-card').first()).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.book-card').first()).toBeVisible();
    await context.close();
  }
});
