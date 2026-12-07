import path from 'node:path';
import { pathToFileURL } from 'node:url';

async function loadPlaywright() {
  for (const spec of ['@playwright/test', 'playwright/test']) {
    try { return await import(spec); } catch {}
  }
  const fallback = path.join(path.dirname(process.execPath), 'node_modules', 'playwright', 'index.mjs');
  return import(pathToFileURL(fallback).href);
}

const pw = await loadPlaywright();
const defineConfig = pw.defineConfig || ((cfg) => cfg);

export default defineConfig({
  testDir: '.',
  testMatch: ['cad-tool-audit-remediation.test.js'],
  timeout: 180000,
  use: {
    headless: true,
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    screenshot: 'only-on-failure',
    video: 'off',
  },
  webServer: {
    command: 'node cad-test-server.mjs',
    url: 'http://127.0.0.1:3098/index.html',
    reuseExistingServer: true,
    timeout: 30000,
  },
});
