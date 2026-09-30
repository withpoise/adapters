/**
 * The implementation side of a capture: a component rendered by its Storybook story, or a screen
 * rendered by the running app, as a PNG. Playwright is loaded only when a capture needs it.
 */

import { trimUniformBorder } from '@stele/adapter-kit';
import type { Browser, BrowserContext, Page } from 'playwright';
import type { SignIn } from './config.ts';

export interface RendererOptions {
  /** CSS selectors hidden in every screen capture. */
  hide: readonly string[];
  /** A CSS selector of loading placeholders a capture waits to disappear. */
  busy: string;
  signIn?: SignIn;
  /** The adapter's configuration file, named when a screen needs a sign-in it lacks. */
  configFile?: string;
}

export class Renderer {
  private browser: Browser | undefined;
  private readonly signedIn = new Map<string, BrowserContext>();
  private readonly options: RendererOptions;

  constructor(options: RendererOptions) {
    this.options = options;
  }

  async close(): Promise<void> {
    for (const context of this.signedIn.values()) await context.close();
    await this.browser?.close();
  }

  private async launch(): Promise<Browser> {
    if (this.browser === undefined) {
      const { chromium } = await import('playwright');
      this.browser = await chromium.launch();
    }
    return this.browser;
  }

  /**
   * Renders a story in Storybook's iframe and returns the box around what it drew. Args go through Storybook's channel rather than the URL: the URL only
   * carries args that have a control, and cva variant props often have none.
   */
  async story(
    storybookUrl: string,
    storyId: string,
    args?: Record<string, string | number | boolean>,
    viewportWidth = 1280,
  ): Promise<Buffer> {
    const browser = await this.launch();
    const width = viewportWidth;
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    try {
      const query = new URLSearchParams({ id: storyId, viewMode: 'story' });
      const response = await page.goto(`${storybookUrl}/iframe.html?${query}`, {
        waitUntil: 'networkidle',
      });
      if (!response?.ok())
        throw new Error(`Storybook answered ${response?.status()} for ${storyId}`);
      await page.waitForSelector('#storybook-root > *', { timeout: 15_000 });
      if (args && Object.keys(args).length > 0) {
        // Strings, not functions: tsx names inner functions with a helper the page lacks.
        await page.waitForFunction('window.__STORYBOOK_ADDONS_CHANNEL__ !== undefined', undefined, {
          timeout: 15_000,
        });
        await page.evaluate(`new Promise((resolve) => {
          const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
          const done = () => { channel.off('storyRendered', done); resolve(); };
          channel.on('storyRendered', done);
          channel.emit('updateStoryArgs', { storyId: ${JSON.stringify(storyId)}, updatedArgs: ${JSON.stringify(args)} });
          setTimeout(done, 5000);
        })`);
      }
      if (await page.locator('.sb-show-errordisplay').isVisible()) {
        throw new Error(`story ${storyId} failed to render`);
      }
      await settle(page, this.options.busy);
      // The union of every painted element the story rendered, portals included; full-width
      // wrappers and Storybook's own chrome are not the component.
      const box = (await page.evaluate(`(() => {
        const full = window.innerWidth - 1;
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
        for (const element of document.body.querySelectorAll('*')) {
          if (element.closest('#storybook-docs, .sb-wrapper, .sb-errordisplay, .sb-nopreview, script, style')) continue;
          const rect = element.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0 || (rect.left <= 0 && rect.width >= full)) continue;
          const style = getComputedStyle(element);
          if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
          const painted = element.children.length === 0 || /^(IMG|SVG|INPUT|TEXTAREA|BUTTON|CANVAS)$/i.test(element.tagName)
            || style.backgroundColor !== 'rgba(0, 0, 0, 0)' || style.backgroundImage !== 'none'
            || style.borderTopWidth !== '0px' || style.boxShadow !== 'none';
          if (!painted) continue;
          left = Math.min(left, rect.left); top = Math.min(top, rect.top);
          right = Math.max(right, rect.right); bottom = Math.max(bottom, rect.bottom);
        }
        if (!Number.isFinite(left)) return null;
        return { x: Math.max(0, Math.floor(left)), y: Math.max(0, Math.floor(top)),
          width: Math.ceil(right - Math.max(0, Math.floor(left))), height: Math.ceil(bottom - Math.max(0, Math.floor(top))) };
      })()`)) as { x: number; y: number; width: number; height: number } | null;
      if (!box) throw new Error(`story ${storyId} rendered nothing visible`);
      return trimUniformBorder(await page.screenshot({ clip: box, animations: 'disabled' }));
    } finally {
      await page.close();
    }
  }

  /**
   * Renders a screen of the running app at the viewport, signed in as `user` when given, with the
   * app's inner scroll containers expanded so the whole screen is in one image.
   */
  async screen(options: {
    appUrl: string;
    route: string;
    viewport: { width: number; height: number };
    user?: string;
    ready?: string;
    click?: string;
  }): Promise<Buffer> {
    const context = await this.context(options.appUrl, options.user);
    const page = await context.newPage();
    try {
      await page.setViewportSize(options.viewport);
      await page.goto(`${options.appUrl}${options.route}`, {
        waitUntil: 'networkidle',
        timeout: 60_000,
      });
      if (options.ready) await page.waitForSelector(options.ready, { timeout: 30_000 });
      if (options.click) {
        // Click once the page is hydrated, and wait for the navigation it starts.
        await settle(page, this.options.busy);
        const name = options.click;
        const before = page.url();
        const target = page
          .getByRole('button', { name })
          .or(page.getByRole('link', { name }))
          .first();
        await target.click({ timeout: 30_000 });
        await page.waitForURL((url) => url.toString() !== before, { timeout: 15_000 });
        await page.waitForLoadState('networkidle');
      }
      if (this.options.hide.length > 0) {
        await page.addStyleTag({ content: `${this.options.hide.join(', ')} { display: none !important; }` });
      }
      await settle(page, this.options.busy);
      await page.evaluate(() => {
        for (const element of document.querySelectorAll<HTMLElement>('body *')) {
          const style = getComputedStyle(element);
          const scrolls =
            /(auto|scroll|hidden)/.test(style.overflowY) &&
            element.scrollHeight > element.clientHeight + 1;
          if (scrolls) {
            element.style.overflowY = 'visible';
            element.style.maxHeight = 'none';
            element.style.height = 'auto';
            for (let parent = element.parentElement; parent; parent = parent.parentElement) {
              parent.style.height = 'auto';
              parent.style.maxHeight = 'none';
              parent.style.overflow = 'visible';
            }
          }
        }
      });
      await settle(page, this.options.busy);
      return await page.screenshot({ fullPage: true, animations: 'disabled' });
    } finally {
      await page.close();
    }
  }

  private async context(appUrl: string, user: string | undefined): Promise<BrowserContext> {
    const key = user ?? '';
    const existing = this.signedIn.get(key);
    if (existing) return existing;
    const browser = await this.launch();
    const context = await browser.newContext({ deviceScaleFactor: 1, locale: 'en-US' });
    if (user) {
      const signIn = this.options.signIn;
      if (!signIn) throw new Error(`screen members sign ${user} in, but ${this.options.configFile ?? 'the configuration'} configures no signIn`);
      const password = process.env[signIn.passwordVariable];
      if (!password) throw new Error(`${signIn.passwordVariable} is not set; the sign-in needs the users' password`);
      const body = Object.fromEntries(
        Object.entries(signIn.body).map(([field, value]) => [
          field,
          value.replaceAll('{user}', user).replaceAll('{password}', password),
        ]),
      );
      const page = await context.newPage();
      await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
      // Signed in from the app's own origin, so its session cookie lands there; a rate limit is
      // waited out a few times.
      for (let attempt = 0; ; attempt += 1) {
        const answer = await page.evaluate(
          async ({ path, content }) => {
            const response = await fetch(path, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify(content),
            });
            return {
              status: response.status,
              retryAfter: response.headers.get('retry-after') ?? response.headers.get('x-retry-after'),
            };
          },
          { path: signIn.path, content: body },
        );
        if (answer.status >= 200 && answer.status < 300) break;
        if (answer.status !== 429 || attempt >= 3) throw new Error(`signing ${user} in failed: ${answer.status}`);
        await page.waitForTimeout((Number(answer.retryAfter ?? 10) || 10) * 1000 + 250);
      }
      await page.close();
    }
    this.signedIn.set(key, context);
    return context;
  }
}

/** Waits for fonts, for loading placeholders to go, and for two frames. */
async function settle(page: Page, busy: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page
    .waitForFunction(
      (selector) => document.querySelectorAll(selector).length === 0,
      busy,
      {
        timeout: 30_000,
      },
    )
    .catch(() => undefined);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}
