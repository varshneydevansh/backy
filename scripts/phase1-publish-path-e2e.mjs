#!/usr/bin/env node
/**
 * Phase 1 E2E publish-path verification against real local Backy (PostgreSQL 16 +
 * apps/public API + apps/admin Vite UI) and real local devanshvarshney-frontend
 * (Next.js production build with ISR + /api/revalidate webhook, no cache: 'no-store').
 *
 * Proves end-to-end in a headless Chromium browser:
 *   1. Blog post: create -> publish -> verify on local frontend (/blog & /blog/<slug>)
 *      -> edit -> verify update on frontend -> withdraw -> verify gone (404 & absent from /blog).
 *   2. Page with 3 registered frontend components (devansh.site.navigation,
 *      devansh.site.search, devansh.writing.archive): register -> create page ->
 *      add all 3 in visual editor -> publish -> verify all 3 render on local frontend
 *      -> edit component prop -> verify update on frontend -> withdraw -> verify gone (404).
 */

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { accessSync, constants as fsConstants, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const BACKY_ROOT = resolve(SCRIPT_DIR, '..');
const PUBLIC_APP_DIR = resolve(BACKY_ROOT, 'apps/public');
const ADMIN_APP_DIR = resolve(BACKY_ROOT, 'apps/admin');
const FRONTEND_ROOT = process.env.BACKY_FRONTEND_DIR
  ? resolve(process.env.BACKY_FRONTEND_DIR)
  : resolve(BACKY_ROOT, '../devanshvarshney-frontend');
const MIGRATIONS_DIR = resolve(BACKY_ROOT, 'supabase/migrations');

const PATH_PREFIX = '/opt/homebrew/bin:/usr/local/bin';
const BASE_PATH = [PATH_PREFIX, process.env.PATH || '/usr/bin:/bin'].filter(Boolean).join(':');
const PG_ENV = { ...process.env, PATH: BASE_PATH, LC_ALL: 'C', LANG: 'C' };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const getFreePort = () => new Promise((resolvePort, rejectPort) => {
  const server = createServer();
  server.unref();
  server.once('error', rejectPort);
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    server.close(() => resolvePort(port));
  });
});

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      accessSync(candidate, fsConstants.X_OK);
      // Verify sandbox allows spawning/executing it
      execFileSync(candidate, ['--version'], { stdio: 'ignore', timeout: 5000 });
      return candidate;
    } catch {
      // Try next candidate
    }
  }

  const cacheRoot = join(homedir(), '.cache', 'puppeteer', 'chrome-headless-shell');
  if (existsSync(cacheRoot)) {
    const stack = [cacheRoot];
    while (stack.length > 0) {
      const current = stack.pop();
      for (const entry of readdirSync(current, { withFileTypes: true })) {
        const fullPath = join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(fullPath);
        } else if (entry.name === 'chrome-headless-shell') {
          try {
            accessSync(fullPath, fsConstants.X_OK);
            return fullPath;
          } catch {
            // continue
          }
        }
      }
    }
  }

  throw new Error('Could not find an executable Chromium/Chrome binary. Set CHROME_BIN to override.');
}

async function waitForHttp(url, { timeoutMs = 90000, accept = (status) => status >= 200 && status < 500, label = url } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (accept(res.status)) return res;
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    await sleep(300);
  }
  throw new Error(`Timed out waiting for ${label} (${url}): ${lastError?.message || 'no response'}`);
}

async function waitForCondition(fn, { timeoutMs = 25000, intervalMs = 250, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastValue = null;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const result = await fn();
      if (result) return result;
      lastValue = result;
      lastError = null;
    } catch (err) {
      lastError = err;
    }
    await sleep(intervalMs);
  }
  const detail = lastError ? lastError.message : `last value=${JSON.stringify(lastValue)}`;
  throw new Error(`Timed out waiting for ${label}: ${detail}`);
}

function sqlLiteral(value) {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replace(/'/g, "''")}'`;
}

function runPsql(databaseUrl, sql) {
  execFileSync('psql', [databaseUrl, '--set', 'ON_ERROR_STOP=1', '--quiet', '--no-psqlrc'], {
    input: sql,
    env: PG_ENV,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function queryPsql(databaseUrl, sql) {
  return execFileSync('psql', [databaseUrl, '--tuples-only', '--no-align', '--set', 'ON_ERROR_STOP=1', '--quiet', '--no-psqlrc', '-c', sql], {
    env: PG_ENV,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function runPsqlFile(databaseUrl, filePath) {
  execFileSync('psql', [databaseUrl, '--set', 'ON_ERROR_STOP=1', '--quiet', '--no-psqlrc', '-f', filePath], {
    env: PG_ENV,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.pageErrors = [];
    this.ws = null;
  }

  async connect() {
    await new Promise((resolveConnect, rejectConnect) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolveConnect(), { once: true });
      ws.addEventListener('error', (event) => rejectConnect(new Error(`CDP WebSocket error: ${event.message || 'unknown'}`)), { once: true });
      ws.addEventListener('message', (event) => {
        const payload = JSON.parse(String(event.data));
        if (payload.id && this.pending.has(payload.id)) {
          const { resolve: done, reject: fail } = this.pending.get(payload.id);
          this.pending.delete(payload.id);
          if (payload.error) fail(new Error(payload.error.message || JSON.stringify(payload.error)));
          else done(payload.result);
          return;
        }
        if (payload.method === 'Runtime.exceptionThrown') {
          const text = payload.params?.exceptionDetails?.exception?.description
            || payload.params?.exceptionDetails?.text
            || 'Uncaught exception';
          this.pageErrors.push(text);
        } else if (payload.method === 'Runtime.consoleAPICalled' && payload.params?.type === 'error') {
          const text = (payload.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
          this.consoleErrors.push(text);
        }
      });
    });
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Network.enable');
    await this.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolveSend, rejectSend) => {
      this.pending.set(id, { resolve: resolveSend, reject: rejectSend });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result?.exceptionDetails) {
      const msg = result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'Evaluation failed';
      throw new Error(msg);
    }
    return result?.result?.value;
  }

  async goto(url) {
    await this.send('Page.navigate', { url });
    await waitForCondition(
      () => this.evaluate(`document.readyState === 'complete'`),
      { timeoutMs: 25000, intervalMs: 150, label: `page load ${url}` },
    );
  }

  async waitForSelector(selector, { timeoutMs = 25000 } = {}) {
    return waitForCondition(
      () => this.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`),
      { timeoutMs, intervalMs: 150, label: `selector ${selector}` },
    );
  }

  async click(selector, { timeoutMs = 25000 } = {}) {
    await this.waitForSelector(selector, { timeoutMs });
    await waitForCondition(
      () => this.evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el || el.disabled) return false;
        el.scrollIntoView({ block: 'center', inline: 'center' });
        el.click();
        return true;
      })()`),
      { timeoutMs, intervalMs: 150, label: `clickable ${selector}` },
    );
  }

  async fill(selector, value, { timeoutMs = 25000 } = {}) {
    await waitForCondition(
      () => this.evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        return Boolean(el && !el.disabled);
      })()`),
      { timeoutMs, intervalMs: 150, label: `enabled input ${selector}` },
    );
    const ok = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el || el.disabled) return false;
      el.focus();
      const proto = el.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : el.tagName === 'SELECT'
          ? window.HTMLSelectElement.prototype
          : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, ${JSON.stringify(String(value))});
      else el.value = ${JSON.stringify(String(value))};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    assert(ok, `Failed to fill ${selector}`);
  }

  async getText() {
    return this.evaluate(`document.body?.innerText || ''`);
  }

  close() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.close();
    }
  }
}

function spawnManaged(cmd, args, { cwd, env, label, logs }) {
  const child = spawn(cmd, args, {
    cwd,
    env: { ...env, PATH: BASE_PATH },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const buf = [];
  const push = (chunk) => {
    const line = String(chunk);
    buf.push(line);
    if (buf.length > 200) buf.shift();
  };
  child.stdout?.on('data', push);
  child.stderr?.on('data', push);
  logs.set(label, buf);
  return child;
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((done) => child.once('exit', done));
  child.kill('SIGTERM');
  const timer = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }, 5000);
  await exited;
  clearTimeout(timer);
}

async function verifyFrontendHttp(url, predicate, { timeoutMs = 20000, label = url } = {}) {
  let lastSnapshot = null;
  try {
    return await waitForCondition(async () => {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(8000) });
      const text = await res.text();
      const bodyText = text
        .replace(/<head[\s\S]*?<\/head>/i, '')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      lastSnapshot = {
        status: res.status,
        preview: bodyText.slice(0, 700),
      };
      return predicate({ status: res.status, text, bodyText }) ? { status: res.status, text, bodyText } : null;
    }, { timeoutMs, intervalMs: 350, label });
  } catch (err) {
    throw new Error(`${err.message} | lastResponse=${JSON.stringify(lastSnapshot)}`);
  }
}

async function main() {
  assert(existsSync(join(FRONTEND_ROOT, '.next', 'BUILD_ID')), `Frontend production build missing at ${FRONTEND_ROOT}/.next. Run npm run build in devanshvarshney-frontend first.`);

  const storageMode = (process.env.BACKY_E2E_STORAGE || 'postgres').trim().toLowerCase();
  const externalPgAdminUrl = (process.env.BACKY_TEST_PG_ADMIN_URL || '').trim();
  const chromeBin = findChromeBinary();
  const workDir = mkdtempSync(join('/tmp', 'backy-phase1-e2e-'));
  const pgDataDir = join(workDir, 'pgdata');
  const pgSocketDir = join(workDir, 'pgsock');
  const pgLogFile = join(workDir, 'postgres.log');
  const demoApiCwd = join(workDir, 'demo-api-cwd');
  const chromeProfileDir = join(workDir, 'chrome-profile');
  mkdirSync(pgSocketDir, { recursive: true });
  mkdirSync(demoApiCwd, { recursive: true });
  mkdirSync(chromeProfileDir, { recursive: true });

  const pgPort = await getFreePort();
  const apiPort = await getFreePort();
  const adminPort = await getFreePort();
  const frontendPort = await getFreePort();
  const cdpPort = await getFreePort();

  const dbUser = 'backy_e2e';
  const tempDbName = `backy_phase1_e2e_${randomBytes(6).toString('hex')}`;
  let databaseUrl = `postgresql://${dbUser}@127.0.0.1:${pgPort}/postgres`;
  const apiOrigin = `http://127.0.0.1:${apiPort}`;
  const adminOrigin = `http://127.0.0.1:${adminPort}`;
  const frontendOrigin = `http://127.0.0.1:${frontendPort}`;

  // Ephemeral test credentials & secrets (never committed or logged)
  const ownerId = randomUUID();
  const teamId = randomUUID();
  const siteId = storageMode === 'demo' ? 'site-demo' : randomUUID();
  const ownerEmail = storageMode === 'demo' ? 'admin@backy.io' : 'phase1-owner@backy.local';
  const ownerPassword = randomBytes(18).toString('base64url');
  const passwordSalt = randomBytes(16).toString('hex');
  const passwordHash = scryptSync(ownerPassword, passwordSalt, 64).toString('hex');
  const revalidateSecret = randomBytes(24).toString('hex');

  const logs = new Map();
  let pgStarted = false;
  let createdTempDb = false;
  let apiChild = null;
  let adminChild = null;
  let frontendChild = null;
  let chromeChild = null;
  let cdp = null;

  const checkedUrls = [];

  const siteWebhookConfig = {
    enabled: true,
    endpoints: [
      {
        id: 'local-frontend-revalidate',
        name: 'Local Frontend Revalidate',
        url: `${frontendOrigin}/api/revalidate`,
        enabled: true,
        eventKinds: ['site-updated'],
        headers: {
          'x-revalidate-secret': revalidateSecret,
        },
      },
    ],
  };

  try {
    if (storageMode === 'demo') {
      console.log('[setup] Using isolated disposable demo store (BACKY_E2E_STORAGE=demo)...');
    } else {
      if (externalPgAdminUrl) {
        console.log(`[setup] Creating clean database ${tempDbName} via BACKY_TEST_PG_ADMIN_URL...`);
        runPsql(externalPgAdminUrl, `CREATE DATABASE "${tempDbName}";`);
        createdTempDb = true;
        const parsed = new URL(externalPgAdminUrl);
        parsed.pathname = `/${tempDbName}`;
        databaseUrl = parsed.toString();
      } else {
        console.log('[setup] Initializing clean disposable PostgreSQL 16 cluster...');
        execFileSync('initdb', [
          '-D', pgDataDir,
          '--username', dbUser,
          '--encoding', 'UTF8',
          '--no-locale',
          '--auth-local', 'trust',
          '--auth-host', 'trust',
          '-c', 'shared_memory_type=mmap',
          '-c', 'dynamic_shared_memory_type=mmap',
        ], { env: PG_ENV, stdio: 'pipe', encoding: 'utf8' });

        execFileSync('pg_ctl', [
          '-D', pgDataDir,
          '-l', pgLogFile,
          '-o', `-h 127.0.0.1 -p ${pgPort} -k ${pgSocketDir} -c shared_memory_type=mmap -c dynamic_shared_memory_type=mmap`,
          'start',
        ], { env: PG_ENV, stdio: 'pipe', encoding: 'utf8' });
        pgStarted = true;
      }

      runPsql(databaseUrl, `
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
        END $$;
        CREATE SCHEMA IF NOT EXISTS auth;
        CREATE TABLE IF NOT EXISTS auth.users (
          id UUID PRIMARY KEY,
          email TEXT,
          raw_user_meta_data JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
      `);

      const migrationFiles = readdirSync(MIGRATIONS_DIR)
        .filter((name) => /^\d+.*\.sql$/.test(name))
        .sort();
      for (const file of migrationFiles) {
        runPsqlFile(databaseUrl, join(MIGRATIONS_DIR, file));
      }

      const siteSettings = {
        seo: { title: 'Phase 1 Local Site', description: 'Phase 1 E2E verification site' },
        webhooks: siteWebhookConfig,
      };

      runPsql(databaseUrl, `
        INSERT INTO auth.users (id, email, raw_user_meta_data)
        VALUES (${sqlLiteral(ownerId)}, ${sqlLiteral(ownerEmail)}, '{"full_name":"Phase 1 Owner","role":"admin"}'::jsonb);

        INSERT INTO public.profiles (id, email, full_name, role, status, is_active)
        VALUES (${sqlLiteral(ownerId)}, ${sqlLiteral(ownerEmail)}, 'Phase 1 Owner', 'admin', 'active', TRUE)
        ON CONFLICT (id) DO UPDATE SET
          email = EXCLUDED.email,
          full_name = EXCLUDED.full_name,
          role = EXCLUDED.role,
          status = EXCLUDED.status,
          is_active = EXCLUDED.is_active;

        INSERT INTO public.admin_user_credentials (user_id, password_hash, salt)
        VALUES (${sqlLiteral(ownerId)}, ${sqlLiteral(passwordHash)}, ${sqlLiteral(passwordSalt)});

        INSERT INTO public.teams (id, name, slug, owner_id)
        VALUES (${sqlLiteral(teamId)}, 'Phase 1 Team', 'phase-1-team', ${sqlLiteral(ownerId)});

        INSERT INTO public.team_members (team_id, user_id, role)
        VALUES (${sqlLiteral(teamId)}, ${sqlLiteral(ownerId)}, 'admin');

        INSERT INTO public.sites (id, team_id, name, slug, description, is_published, published_at, settings)
        VALUES (
          ${sqlLiteral(siteId)},
          ${sqlLiteral(teamId)},
          'Phase 1 Site',
          'phase-1-site',
          'Local E2E publish-path verification site',
          TRUE,
          NOW(),
          ${sqlLiteral(JSON.stringify(siteSettings))}::jsonb
        );
      `);
    }

    // 2. Start Backy API (apps/public), Backy Admin (apps/admin), and devanshvarshney-frontend
    console.log('[setup] Starting local Backy API, Admin UI, and Frontend...');
    const nextBinBacky = resolve(BACKY_ROOT, 'node_modules/next/dist/bin/next');
    const viteBinAdmin = resolve(BACKY_ROOT, 'node_modules/vite/bin/vite.js');
    const nextBinFrontend = resolve(FRONTEND_ROOT, 'node_modules/next/dist/bin/next');

    const apiEnv = {
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      BACKY_ALLOW_PRODUCTION_LOCAL_ADMIN_AUTH: 'true',
      BACKY_CORS_ALLOWED_ORIGINS: `${adminOrigin},${frontendOrigin},${apiOrigin}`,
      BACKY_ADMIN_TRUSTED_ORIGINS: `${adminOrigin},${apiOrigin}`,
      BACKY_PUBLIC_API_BASE_URL: `${apiOrigin}/api`,
      ...(storageMode === 'demo'
        ? {
            BACKY_DATA_MODE: 'demo',
            BACKY_ALLOW_PRODUCTION_DEMO_MODE: 'true',
            BACKY_ADMIN_DEMO_PASSWORD: ownerPassword,
          }
        : {
            BACKY_DATABASE_URL: databaseUrl,
          }),
    };

    assert(existsSync(join(PUBLIC_APP_DIR, '.next', 'BUILD_ID')), `Backy API production build missing at ${PUBLIC_APP_DIR}/.next. Run npm --prefix apps/public run build first.`);
    apiChild = spawnManaged(
      process.execPath,
      [nextBinBacky, 'start', PUBLIC_APP_DIR, '-H', '127.0.0.1', '-p', String(apiPort)],
      {
        cwd: storageMode === 'demo' ? demoApiCwd : PUBLIC_APP_DIR,
        label: 'backy-api',
        logs,
        env: apiEnv,
      },
    );

    adminChild = spawnManaged(process.execPath, [viteBinAdmin, '--host', '127.0.0.1', '--port', String(adminPort), '--strictPort'], {
      cwd: ADMIN_APP_DIR,
      label: 'backy-admin',
      logs,
      env: {
        NODE_ENV: 'development',
        VITE_BACKY_PUBLIC_API_BASE_URL: `${apiOrigin}/api`,
        VITE_BACKY_ADMIN_API_BASE_URL: `${apiOrigin}/api/admin`,
      },
    });

    frontendChild = spawnManaged(process.execPath, [nextBinFrontend, 'start', '-H', '127.0.0.1', '-p', String(frontendPort)], {
      cwd: FRONTEND_ROOT,
      label: 'frontend',
      logs,
      env: {
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        BACKY_REVALIDATE_SECRET: revalidateSecret,
        BACKY_PUBLIC_API_BASE_URL: `${apiOrigin}/api`,
        NEXT_PUBLIC_BACKY_API_BASE_URL: `${apiOrigin}/api`,
        BACKY_SITE_ID: siteId,
        NEXT_PUBLIC_BACKY_SITE_ID: siteId,
        BACKY_SITE_PUBLIC_HOST: `127.0.0.1:${frontendPort}`,
        NEXT_PUBLIC_BACKY_SITE_PUBLIC_HOST: `127.0.0.1:${frontendPort}`,
      },
    });

    await waitForHttp(`${apiOrigin}/api/sites/${siteId}/manifest`, {
      timeoutMs: 90000,
      accept: (status) => status === 200,
      label: 'Backy API manifest',
    });
    await waitForHttp(`${adminOrigin}/login`, {
      timeoutMs: 60000,
      accept: (status) => status === 200,
      label: 'Backy Admin UI',
    });
    await waitForHttp(`${frontendOrigin}/blog`, {
      timeoutMs: 60000,
      accept: (status) => status === 200,
      label: 'Local Frontend /blog',
    });

    // 3. Launch headless Chromium and connect via CDP (auto-fallback to --single-process in restricted sandboxes)
    console.log('[setup] Launching headless Chromium...');
    const launchChrome = async (extraArgs = []) => {
      const child = spawnManaged(chromeBin, [
        '--headless',
        '--disable-gpu',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        ...extraArgs,
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${chromeProfileDir}`,
        'about:blank',
      ], {
        cwd: workDir,
        label: 'chrome',
        logs,
        env: process.env,
      });
      const res = await waitForHttp(`http://127.0.0.1:${cdpPort}/json/list`, {
        timeoutMs: extraArgs.length === 0 ? 6000 : 25000,
        accept: (status) => status === 200,
        label: 'Chromium CDP targets',
      });
      return { child, res };
    };

    let targetsRes;
    if (process.env.BACKY_CHROME_SINGLE_PROCESS === '1') {
      const launched = await launchChrome(['--single-process']);
      chromeChild = launched.child;
      targetsRes = launched.res;
    } else {
      try {
        const launched = await launchChrome([]);
        chromeChild = launched.child;
        targetsRes = launched.res;
      } catch {
        await stopChild(chromeChild);
        console.log('[setup] Retrying headless Chromium with --single-process...');
        const launched = await launchChrome(['--single-process']);
        chromeChild = launched.child;
        targetsRes = launched.res;
      }
    }
    const targets = await targetsRes.json();
    const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl) || targets[0];
    assert(pageTarget?.webSocketDebuggerUrl, 'No Chromium page target available');

    cdp = new CdpSession(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();

    // 4. Log in to Backy Admin via the real login page
    console.log('[auth] Logging into Backy Admin UI...');
    await cdp.goto(`${adminOrigin}/login`);
    await cdp.fill('[data-testid="login-email-input"]', ownerEmail);
    await cdp.fill('[data-testid="login-password-input"]', ownerPassword);
    await cdp.click('[data-testid="login-submit"]');
    await waitForCondition(
      () => cdp.evaluate(`!window.location.pathname.startsWith('/login')`),
      { timeoutMs: 25000, label: 'redirect after admin login' },
    );

    if (storageMode === 'demo') {
      const webhookPatch = await cdp.evaluate(`(async () => {
        const res = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${siteId}`)}, {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ settings: { webhooks: ${JSON.stringify(siteWebhookConfig)} } }),
        });
        return { status: res.status, ok: res.ok, body: await res.json().catch(() => null) };
      })()`);
      assert.equal(webhookPatch.status, 200, `Failed to configure site-demo webhook: ${JSON.stringify(webhookPatch)}`);
    }

    // =========================================================================
    // TEST 1: BLOG POST E2E (Create -> Publish -> Verify -> Edit -> Verify -> Withdraw -> Verify Gone)
    // =========================================================================
    console.log('[test 1] Running Blog Post publish/edit/withdraw E2E...');
    const postSlug = `phase1-post-${randomUUID().slice(0, 8)}`;
    const initialTitle = 'Phase One Published Essay';
    const updatedTitle = 'Phase One Updated Essay Title';
    const initialExcerpt = 'Initial excerpt proving the local publish path.';
    const updatedExcerpt = 'Updated excerpt proving live edit revalidation.';
    const frontendBlogIndexUrl = `${frontendOrigin}/blog`;
    const frontendPostUrl = `${frontendOrigin}/blog/${postSlug}`;
    checkedUrls.push(frontendBlogIndexUrl, frontendPostUrl);

    await cdp.goto(`${adminOrigin}/blog/new`);
    await cdp.fill('[data-testid="blog-create-title-input"]', initialTitle);
    await cdp.fill('[data-testid="blog-create-slug-input"]', postSlug);
    await waitForCondition(
      () => cdp.evaluate(`(() => {
        const btn = document.querySelector('[data-testid="blog-create-submit-button"]');
        return Boolean(btn && btn.getAttribute('data-can-submit') === 'true' && !btn.disabled);
      })()`),
      { timeoutMs: 25000, label: 'blog create submit button ready (data-can-submit=true)' },
    );
    await cdp.click('[data-testid="blog-create-submit-button"]');
    await waitForCondition(
      () => cdp.evaluate(`/^\\/blog\\/[^/]+$/.test(window.location.pathname) && window.location.pathname !== '/blog/new'`),
      { timeoutMs: 25000, label: 'navigation to blog post editor' },
    );
    const createdBlogUrl = new URL(await cdp.evaluate(`window.location.href`));
    createdBlogUrl.searchParams.delete('focus');
    const blogEditorUrl = createdBlogUrl.toString();
    if (await cdp.evaluate(`!document.querySelector('#blog-editor-draft textarea')`)) {
      await cdp.goto(blogEditorUrl);
    }

    // Add excerpt, save, and publish
    await cdp.fill('#blog-editor-draft textarea', initialExcerpt);
    await cdp.click('[data-testid="blog-editor-save"]');
    await waitForCondition(
      () => cdp.evaluate(`(() => {
        const publishBtn = document.querySelector('[data-testid="blog-editor-publish"]');
        return Boolean(publishBtn && !publishBtn.disabled);
      })()`),
      { timeoutMs: 20000, label: 'blog publish button enabled after save' },
    );
    await cdp.click('[data-testid="blog-editor-publish"]');
    await waitForCondition(
      () => cdp.evaluate(`(() => {
        const archiveBtn = document.querySelector('[data-testid="blog-editor-archive"]');
        return Boolean(archiveBtn && !archiveBtn.disabled);
      })()`),
      { timeoutMs: 20000, label: 'blog post published state' },
    );

    // Verify published post appears on local frontend (/blog/<slug> and /blog)
    await verifyFrontendHttp(
      frontendPostUrl,
      ({ status, text }) => status === 200 && text.includes(initialTitle),
      { label: `published blog post at ${frontendPostUrl}` },
    );
    await cdp.goto(frontendPostUrl);
    const publishedPostText = await cdp.getText();
    assert(publishedPostText.includes(initialTitle), `Frontend post page missing title "${initialTitle}"`);

    await verifyFrontendHttp(
      frontendBlogIndexUrl,
      ({ status, text }) => status === 200 && text.includes(initialTitle) && text.includes(initialExcerpt),
      { label: `published blog post listed at ${frontendBlogIndexUrl}` },
    );
    await cdp.goto(frontendBlogIndexUrl);
    const blogIndexTextAfterPublish = await cdp.getText();
    assert(blogIndexTextAfterPublish.includes(initialTitle), `Frontend /blog index missing "${initialTitle}"`);
    assert(blogIndexTextAfterPublish.includes(initialExcerpt), `Frontend /blog index missing excerpt "${initialExcerpt}"`);

    // Edit post in Backy Admin and save
    await cdp.goto(blogEditorUrl);
    await cdp.fill('#blog-editor-draft input[placeholder="Untitled post"]', updatedTitle);
    await cdp.fill('#blog-editor-draft textarea', updatedExcerpt);
    await cdp.click('[data-testid="blog-editor-save"]');
    await waitForCondition(
      () => cdp.evaluate(`(() => {
        const saveBtn = document.querySelector('[data-testid="blog-editor-save"]');
        const body = document.body?.innerText || '';
        return Boolean(saveBtn && !saveBtn.disabled && body.includes('Post saved and revision snapshot recorded.'));
      })()`),
      { timeoutMs: 20000, label: 'blog post saved confirmation after edit' },
    );

    // Verify updated post appears on local frontend via /api/revalidate
    await verifyFrontendHttp(
      frontendPostUrl,
      ({ status, bodyText }) => status === 200 && bodyText.includes(updatedTitle) && bodyText.includes(updatedExcerpt) && !bodyText.includes(initialTitle),
      { label: `updated blog post at ${frontendPostUrl}` },
    );
    await cdp.goto(frontendPostUrl);
    const updatedPostText = await cdp.getText();
    assert(updatedPostText.includes(updatedTitle), `Frontend post page missing updated title "${updatedTitle}"`);
    assert(!updatedPostText.includes(initialTitle), `Frontend post page still shows stale title "${initialTitle}"`);

    await verifyFrontendHttp(
      frontendBlogIndexUrl,
      ({ status, bodyText }) => status === 200 && bodyText.includes(updatedTitle) && bodyText.includes(updatedExcerpt) && !bodyText.includes(initialTitle),
      { label: `updated blog post on ${frontendBlogIndexUrl}` },
    );

    // Withdraw (archive) post in Backy Admin
    await cdp.goto(blogEditorUrl);
    await cdp.click('[data-testid="blog-editor-archive"]');
    await waitForCondition(
      () => cdp.evaluate(`(() => {
        const archiveBtn = document.querySelector('[data-testid="blog-editor-archive"]');
        return Boolean(!archiveBtn || archiveBtn.disabled);
      })()`),
      { timeoutMs: 20000, label: 'blog post archived state' },
    );

    // Verify post is gone (404 on /blog/<slug> and absent from /blog)
    await verifyFrontendHttp(
      frontendPostUrl,
      ({ status }) => status === 404,
      { label: `withdrawn blog post 404 at ${frontendPostUrl}` },
    );
    await verifyFrontendHttp(
      frontendBlogIndexUrl,
      ({ status, text }) => status === 200 && !text.includes(updatedTitle) && !text.includes(initialTitle),
      { label: `withdrawn blog post absent from ${frontendBlogIndexUrl}` },
    );
    await cdp.goto(frontendBlogIndexUrl);
    const blogIndexAfterWithdraw = await cdp.getText();
    assert(!blogIndexAfterWithdraw.includes(updatedTitle), 'Withdrawn post still appears on /blog');
    console.log('[test 1] PASS: Blog post create -> publish -> edit -> withdraw verified.');

    // =========================================================================
    // TEST 2: PAGE WITH 3 REGISTERED FRONTEND COMPONENTS E2E
    // =========================================================================
    console.log('[test 2] Running Page with 3 registered frontend components E2E...');

    // Register the 3 native frontend components via the authenticated admin session inside browser
    const componentsToRegister = [
      {
        componentKey: 'devansh.site.navigation',
        version: '1.0.0',
        displayName: 'Site Navigation',
        type: 'interactiveFigure',
        status: 'active',
        reviewStatus: 'approved',
        renderMode: 'trusted-component',
        source: 'registry',
        description: 'Top navigation bar rendered by the custom frontend.',
        controls: [
          { key: 'brand', label: 'Brand Name', type: 'text', defaultValue: 'Devansh Phase 1' },
        ],
        dependencyMetadata: {
          defaultProps: { brand: 'Devansh Phase 1' },
        },
        fallback: { title: 'Site Navigation', text: 'Navigation bar' },
      },
      {
        componentKey: 'devansh.site.search',
        version: '1.0.0',
        displayName: 'Site Search',
        type: 'interactiveFigure',
        status: 'active',
        reviewStatus: 'approved',
        renderMode: 'trusted-component',
        source: 'registry',
        description: 'Public metadata search rendered by the custom frontend.',
        controls: [
          { key: 'label', label: 'Search Label', type: 'text', defaultValue: 'Search phase one site' },
        ],
        dependencyMetadata: {
          defaultProps: { label: 'Search phase one site' },
        },
        fallback: { title: 'Site Search', text: 'Search input' },
      },
      {
        componentKey: 'devansh.writing.archive',
        version: '1.0.0',
        displayName: 'Writing Archive',
        type: 'interactiveFigure',
        status: 'active',
        reviewStatus: 'approved',
        renderMode: 'trusted-component',
        source: 'registry',
        description: 'Writing archive section rendered by the custom frontend.',
        controls: [
          { key: 'title', label: 'Archive Title', type: 'text', defaultValue: 'Initial Archive Heading' },
          { key: 'intro', label: 'Archive Intro', type: 'text', defaultValue: 'Initial archive introduction copy.' },
        ],
        dependencyMetadata: {
          defaultProps: {
            title: 'Initial Archive Heading',
            intro: 'Initial archive introduction copy.',
          },
        },
        fallback: { title: 'Writing Archive', text: 'Published writing archive' },
      },
    ];

    await cdp.goto(`${adminOrigin}/pages/new`);
    const registrationResults = await cdp.evaluate(`(async () => {
      const components = ${JSON.stringify(componentsToRegister)};
      const results = [];
      for (const comp of components) {
        const res = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${siteId}/interactive-components`)}, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(comp),
        });
        const body = await res.json().catch(() => null);
        results.push({ key: comp.componentKey, status: res.status, ok: res.ok, error: body?.error || null });
      }
      return results;
    })()`);
    for (const r of registrationResults) {
      assert.equal(r.status, 201, `Failed to register ${r.key}: ${JSON.stringify(r)}`);
    }

    // Create a new page via /pages/new
    const pageTitle = `Phase One Components ${randomUUID().slice(0, 6)}`;
    const pageSlug = pageTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    await cdp.waitForSelector('[data-testid="page-create-title-input"]');
    await cdp.fill('[data-testid="page-create-site-input"]', siteId);
    await cdp.fill('[data-testid="page-create-title-input"]', pageTitle);
    await cdp.click('[data-testid="page-create-primary-submit"]');
    await waitForCondition(
      () => cdp.evaluate(`/^\\/pages\\/[^/]+\\/edit$/.test(window.location.pathname)`),
      { timeoutMs: 25000, label: 'navigation to page visual editor' },
    );
    const createdPageUrl = new URL(await cdp.evaluate(`window.location.href`));
    createdPageUrl.searchParams.delete('focus');
    const pageEditorUrl = createdPageUrl.toString();
    await cdp.goto(pageEditorUrl);

    // Ensure component library "Site components" category is open and add all 3 registered components
    await cdp.waitForSelector('[data-testid="editor-save-page"]');
    await cdp.click('[data-testid="editor-component-category-registered"]');

    const waitForPageEditorSaved = async (prevSavedAt, label) => {
      await waitForCondition(async () => {
        const state = await cdp.evaluate(`(() => {
          const el = document.querySelector('[data-testid="editor-save-status"]');
          if (!el) return null;
          return {
            saveState: el.getAttribute('data-save-state') || '',
            pendingChanges: el.getAttribute('data-pending-changes') || '',
            lastSavedAt: el.getAttribute('data-last-saved-at') || '',
            lastError: el.getAttribute('data-last-error') || '',
          };
        })()`);
        if (!state) return false;
        if (state.saveState === 'error') {
          throw new Error(`Page editor save failed: ${state.lastError || 'unknown error'}`);
        }
        return state.saveState === 'saved'
          && state.pendingChanges === '0'
          && Boolean(state.lastSavedAt)
          && state.lastSavedAt !== prevSavedAt;
      }, { timeoutMs: 20000, intervalMs: 150, label });
    };

    const keys = [
      'devansh.site.navigation',
      'devansh.site.search',
      'devansh.writing.archive',
    ];
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const beforeCount = await cdp.evaluate(`document.querySelectorAll('[data-element-id]').length`);
      const addSelector = `[data-component-add="registered:interactiveFigure:${encodeURIComponent(key)}:1.0.0"]`;
      await cdp.click(addSelector);
      await waitForCondition(
        () => cdp.evaluate(`document.querySelectorAll('[data-element-id]').length > ${beforeCount}`),
        { timeoutMs: 15000, intervalMs: 150, label: `canvas element added for ${key}` },
      );
    }

    // Save and publish page
    const savedAtBeforeInitialSave = await cdp.evaluate(`document.querySelector('[data-testid="editor-save-status"]')?.getAttribute('data-last-saved-at') || ''`);
    await cdp.click('[data-testid="editor-save-page"]');
    await waitForPageEditorSaved(savedAtBeforeInitialSave, 'initial page save confirmation');
    await cdp.click('[data-testid="editor-publish-page"]');
    await waitForCondition(async () => {
      const state = await cdp.evaluate(`(() => {
        const saveEl = document.querySelector('[data-testid="editor-save-status"]');
        const publishBtn = document.querySelector('[data-testid="editor-publish-page"]');
        const topUnpublish = document.querySelector('[data-testid="page-editor-unpublish"]');
        return {
          saveState: saveEl?.getAttribute('data-save-state') || '',
          lastError: saveEl?.getAttribute('data-last-error') || '',
          publishText: (publishBtn?.textContent || '').trim(),
          publishDisabled: Boolean(publishBtn?.disabled),
          hasTopUnpublish: Boolean(topUnpublish && !topUnpublish.disabled),
        };
      })()`);
      if (state.saveState === 'error') {
        throw new Error(`Page publish failed in editor: ${state.lastError || JSON.stringify(state)}`);
      }
      return (state.publishText === 'Unpublish' && !state.publishDisabled) || state.hasTopUnpublish;
    }, { timeoutMs: 25000, intervalMs: 150, label: 'page published state in editor (Unpublish button active)' });

    // Directly verify published state across admin API, Postgres, public /resolve, and public /render before hitting frontend
    const publishedPageId = await cdp.evaluate(`window.location.pathname.match(/^\\/pages\\/([^/]+)\\/edit$/)?.[1] || ''`);
    assert(publishedPageId, 'Could not determine pageId from editor URL');
    const adminPageCheck = await cdp.evaluate(`(async () => {
      const res = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${siteId}/pages/`)} + encodeURIComponent(${JSON.stringify(publishedPageId)}), {
        credentials: 'include',
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    })()`);
    assert.equal(adminPageCheck.status, 200, `Admin GET page failed after publish: ${JSON.stringify(adminPageCheck)}`);
    const adminPage = adminPageCheck.body?.data?.page;
    assert.equal(adminPage?.status, 'published', `Admin page status mismatch after publish: ${JSON.stringify(adminPageCheck.body)}`);
    assert(adminPage?.publishedAt, `Admin page missing publishedAt after publish: ${JSON.stringify(adminPageCheck.body)}`);
    const actualPageSlug = (adminPage.slug || pageSlug).replace(/^\/+/, '');

    if (storageMode !== 'demo') {
      const dbRow = queryPsql(databaseUrl, `SELECT id, slug, status, published_at FROM public.pages WHERE site_id = ${sqlLiteral(siteId)} AND id = ${sqlLiteral(publishedPageId)};`);
      const [rowId, rowSlug, rowStatus, rowPublishedAt] = dbRow.split('|');
      assert.equal(rowId, publishedPageId, `Postgres pages row missing after publish: row=${JSON.stringify(dbRow)}`);
      assert.equal(rowStatus, 'published', `Postgres pages.status mismatch after publish: row=${JSON.stringify(dbRow)}`);
      assert(rowPublishedAt, `Postgres pages.published_at missing after publish: row=${JSON.stringify(dbRow)}`);
      assert.equal(rowSlug, actualPageSlug, `Postgres pages.slug mismatch: db=${rowSlug} admin=${actualPageSlug}`);
    }

    const resolveRes = await fetch(`${apiOrigin}/api/sites/${encodeURIComponent(siteId)}/resolve?path=${encodeURIComponent(`/${actualPageSlug}`)}`, { signal: AbortSignal.timeout(8000) });
    const resolveBody = await resolveRes.json().catch(() => null);
    assert.equal(resolveRes.status, 200, `Public /resolve failed after publish: status=${resolveRes.status} body=${JSON.stringify(resolveBody)}`);

    const renderRes = await fetch(`${apiOrigin}/api/sites/${encodeURIComponent(siteId)}/render?path=${encodeURIComponent(`/${actualPageSlug}`)}&schemaVersion=backy.content-payload.runtime.v1&profile=visitor`, { signal: AbortSignal.timeout(8000) });
    const renderBody = await renderRes.json().catch(() => null);
    assert.equal(renderRes.status, 200, `Public /render failed after publish: status=${renderRes.status} body=${JSON.stringify(renderBody)}`);

    const frontendPageUrl = `${frontendOrigin}/${actualPageSlug}`;
    checkedUrls.push(frontendPageUrl);

    // Verify all 3 registered frontend components render on the local frontend
    await verifyFrontendHttp(
      frontendPageUrl,
      ({ status, text }) => (
        status === 200
        && text.includes('data-backy-site-navigation')
        && text.includes('data-backy-site-search="public-metadata-v1"')
        && text.includes('data-backy-writing-archive="public-blog-v1"')
        && text.includes('Initial Archive Heading')
      ),
      { label: `published 3-component page at ${frontendPageUrl}` },
    );
    await cdp.goto(frontendPageUrl);
    const renderedComponentFlags = await cdp.evaluate(`({
      hasNav: Boolean(document.querySelector('[data-backy-site-navigation]')),
      hasSearch: Boolean(document.querySelector('[data-backy-site-search="public-metadata-v1"]')),
      hasArchive: Boolean(document.querySelector('[data-backy-writing-archive="public-blog-v1"]')),
      text: document.body?.innerText || '',
    })`);
    assert(renderedComponentFlags.hasNav, 'Rendered page missing devansh.site.navigation');
    assert(renderedComponentFlags.hasSearch, 'Rendered page missing devansh.site.search');
    assert(renderedComponentFlags.hasArchive, 'Rendered page missing devansh.writing.archive');
    assert(renderedComponentFlags.text.includes('Initial Archive Heading'), 'Rendered page missing initial archive title');

    // Edit the writing.archive component's title prop in the visual editor and save
    const updatedArchiveTitle = 'Updated Archive Heading Phase One';
    const updatedArchiveIntro = 'Updated archive intro after visual editor save.';
    await cdp.goto(pageEditorUrl);
    await cdp.waitForSelector('[data-testid="editor-save-page"]');

    // Click the writing archive element on canvas so PropertyPanel shows its controls
    await waitForCondition(
      () => cdp.evaluate(`(() => {
        const candidates = Array.from(document.querySelectorAll('[data-element-id]'));
        const target = candidates.find((el) => /Writing Archive|Initial Archive Heading/i.test(el.textContent || ''));
        if (!target) return false;
        target.scrollIntoView({ block: 'center' });
        target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        target.click();
        return Boolean(document.querySelector('[data-testid="editor-interactive-control-input-title"]'));
      })()`),
      { timeoutMs: 20000, label: 'select writing.archive element in editor' },
    );

    await cdp.fill('[data-testid="editor-interactive-control-input-title"]', updatedArchiveTitle);
    await cdp.fill('[data-testid="editor-interactive-control-input-intro"]', updatedArchiveIntro);
    const savedAtBeforePropEditSave = await cdp.evaluate(`document.querySelector('[data-testid="editor-save-status"]')?.getAttribute('data-last-saved-at') || ''`);
    await cdp.click('[data-testid="editor-save-page"]');
    await waitForPageEditorSaved(savedAtBeforePropEditSave, 'page save confirmation after component prop edit');

    // Verify the edited component prop appears live on the local frontend
    await verifyFrontendHttp(
      frontendPageUrl,
      ({ status, text }) => (
        status === 200
        && text.includes(updatedArchiveTitle)
        && text.includes(updatedArchiveIntro)
        && !text.includes('Initial Archive Heading')
      ),
      { label: `updated 3-component page at ${frontendPageUrl}` },
    );
    await cdp.goto(frontendPageUrl);
    const updatedPageText = await cdp.getText();
    assert(updatedPageText.includes(updatedArchiveTitle), 'Frontend page missing updated archive heading');
    assert(updatedPageText.includes(updatedArchiveIntro), 'Frontend page missing updated archive intro');

    // Withdraw (unpublish) the page in Backy Admin
    await cdp.goto(pageEditorUrl);
    await cdp.waitForSelector('[data-testid="editor-save-page"]');
    const hasTopUnpublish = await cdp.evaluate(`Boolean(document.querySelector('[data-testid="page-editor-unpublish"]'))`);
    if (hasTopUnpublish) {
      await cdp.click('[data-testid="page-editor-unpublish"]');
    } else {
      const hasShowPanels = await cdp.evaluate(`Boolean(document.querySelector('[data-testid="page-editor-focus-banner-show-panels"]'))`);
      if (hasShowPanels) {
        await cdp.click('[data-testid="page-editor-focus-banner-show-panels"]');
      }
      await cdp.click('[data-testid="page-editor-panel-unpublish"]');
    }
    await waitForCondition(async () => {
      const check = await cdp.evaluate(`(async () => {
        const res = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${siteId}/pages/`)} + encodeURIComponent(${JSON.stringify(publishedPageId)}), {
          credentials: 'include',
        });
        const json = await res.json().catch(() => null);
        return { status: res.status, pageStatus: json?.data?.page?.status || null };
      })()`);
      return check.status === 200 && check.pageStatus !== 'published';
    }, { timeoutMs: 25000, intervalMs: 200, label: 'page unpublished state confirmed via admin API' });

    // Verify page is gone (404) on the local frontend
    await verifyFrontendHttp(
      frontendPageUrl,
      ({ status }) => status === 404,
      { label: `withdrawn page 404 at ${frontendPageUrl}` },
    );
    console.log('[test 2] PASS: 3-component page create -> publish -> edit -> withdraw verified.');

    console.log(JSON.stringify({
      ok: true,
      tests: [
        { name: 'blog-post-publish-edit-withdraw', status: 'PASS' },
        { name: 'page-3-registered-components-publish-edit-withdraw', status: 'PASS' },
      ],
      checkedUrls,
    }, null, 2));
  } catch (error) {
    console.error('[E2E FAILED]', error?.stack || error);
    if (cdp) {
      try {
        const diag = await cdp.evaluate(`({
          href: window.location.href,
          submitBtn: (() => {
            const btn = document.querySelector('[data-testid="blog-create-submit-button"], [data-testid="page-create-primary-submit"]');
            if (!btn) return null;
            return {
              testId: btn.getAttribute('data-testid'),
              disabled: btn.disabled,
              canSubmit: btn.getAttribute('data-can-submit'),
              blocker: btn.getAttribute('data-blocker'),
              state: btn.getAttribute('data-state'),
              actionStatus: btn.getAttribute('data-action-status'),
            };
          })(),
          bodyPreview: (document.body?.innerText || '').slice(0, 1200),
        })`);
        console.error('\n--- browser state ---\n' + JSON.stringify(diag, null, 2));
      } catch {
        // ignore diagnostic failure
      }
    }
    for (const [label, buf] of logs.entries()) {
      if (buf.length > 0) {
        console.error(`\n--- ${label} tail ---\n${buf.slice(-40).join('')}`);
      }
    }
    if (cdp?.pageErrors?.length) {
      console.error('\n--- browser pageErrors ---\n' + cdp.pageErrors.join('\n'));
    }
    if (cdp?.consoleErrors?.length) {
      console.error('\n--- browser consoleErrors ---\n' + cdp.consoleErrors.slice(-20).join('\n'));
    }
    process.exitCode = 1;
  } finally {
    if (cdp) cdp.close();
    await stopChild(chromeChild);
    await stopChild(frontendChild);
    await stopChild(adminChild);
    await stopChild(apiChild);
    if (createdTempDb && externalPgAdminUrl) {
      try {
        runPsql(externalPgAdminUrl, `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = ${sqlLiteral(tempDbName)} AND pid <> pg_backend_pid(); DROP DATABASE IF EXISTS "${tempDbName}";`);
      } catch {
        // ignore
      }
    }
    if (pgStarted) {
      try {
        execFileSync('pg_ctl', ['-D', pgDataDir, '-m', 'fast', 'stop'], {
          env: PG_ENV,
          stdio: 'ignore',
        });
      } catch {
        // ignore
      }
    }
    rmSync(workDir, { recursive: true, force: true });
  }
}

await main();
