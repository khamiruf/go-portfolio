// Local lab snapshot, not field Core Web Vitals. Build and start preview first.
import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

const origin = process.env.PREVIEW_URL || 'http://127.0.0.1:4321';
const browser = await chromium.launch();
const results = [];
try {
  for (const path of ['/', '/readings/', '/travel/tbilisi-then-mestia-hike/']) {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const session = await context.newCDPSession(page);
    await session.send('Network.enable');
    await session.send('Network.setCacheDisabled', { cacheDisabled: true });
    await session.send('Network.emulateNetworkConditions', {
      offline: false, latency: 80,
      downloadThroughput: 1_600_000 / 8,
      uploadThroughput: 750_000 / 8,
    });
    await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.addInitScript(() => {
      window.labVitals = { lcp: 0, cls: 0 };
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) window.labVitals.lcp = entry.startTime;
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.labVitals.cls += entry.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(new URL(path, origin).href, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
    results.push(await page.evaluate(path => {
      const resources = performance.getEntriesByType('resource');
      const navigation = performance.getEntriesByType('navigation')[0];
      return {
        path,
        fcpMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0),
        lcpMs: Math.round(window.labVitals.lcp),
        cls: Number(window.labVitals.cls.toFixed(4)),
        requests: resources.length + 1,
        transferredKB: Math.round((navigation.transferSize + resources.reduce((sum, entry) => sum + entry.transferSize, 0)) / 1000),
        thirdPartyRequests: resources.filter(entry => new URL(entry.name).origin !== location.origin).length,
      };
    }, path));
    await context.close();
  }
} finally {
  await browser.close();
}
const report = {
  measuredAt: new Date().toISOString(),
  method: 'Single local Chromium run per route; 375×812; fresh cache; 80ms latency; 1.6Mbps down; 4× CPU slowdown; reduced motion. Preview transport differs from Cloudflare. Not field measurements or a before/after latency comparison.',
  results,
};
await writeFile('docs/performance-lab.json', JSON.stringify(report, null, 2) + '\n');
console.table(results);
