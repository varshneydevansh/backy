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
import { fileURLToPath, pathToFileURL } from 'node:url';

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
  const phase2SiteId = storageMode === 'demo' ? 'site-demo' : randomUUID();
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
        VALUES (${sqlLiteral(ownerId)}, ${sqlLiteral(ownerEmail)}, 'Phase 1 Owner', 'owner', 'active', TRUE)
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
        ),
        (
          ${sqlLiteral(phase2SiteId)},
          ${sqlLiteral(teamId)},
          'Phase 2 Contract Site',
          'phase-2-contract-site',
          'Local E2E component contract import verification site',
          TRUE,
          NOW(),
          '{}'::jsonb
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

    const enabledTests = new Set(
      (process.env.BACKY_E2E_TESTS || '1,2,3,4')
        .split(',')
        .map((v) => Number(v.trim()))
        .filter((v) => Number.isFinite(v) && v > 0),
    );

    if (enabledTests.has(1)) {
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
    }

    if (enabledTests.has(2)) {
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
    await waitForCondition(
      () => cdp.evaluate(`(() => {
        const sel = document.querySelector('[data-testid="page-create-site-input"]');
        if (!sel) return false;
        if (sel.tagName === 'SELECT') {
          return Array.from(sel.options).some((opt) => opt.value === ${JSON.stringify(siteId)});
        }
        return !sel.disabled;
      })()`),
      { timeoutMs: 25000, intervalMs: 150, label: 'page create site selector populated' },
    );
    await cdp.fill('[data-testid="page-create-site-input"]', siteId);
    await cdp.fill('[data-testid="page-create-title-input"]', pageTitle);
    await waitForCondition(
      () => cdp.evaluate(`(() => {
        const btn = document.querySelector('[data-testid="page-create-primary-submit"]');
        return Boolean(btn && !btn.disabled && btn.getAttribute('data-can-submit') !== 'false');
      })()`),
      { timeoutMs: 25000, intervalMs: 150, label: 'page create submit button ready' },
    );
    await cdp.evaluate(`(() => {
      const origFetch = window.fetch.bind(window);
      window.__phase1CreatePageCapture = { done: false, ok: false, status: 0, pageId: null, error: null };
      window.fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : (input && typeof input === 'object' && 'url' in input ? input.url : '');
        const method = String((init && init.method) || (input && typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase();
        const res = await origFetch(input, init);
        if (method === 'POST' && url.includes('/api/admin/sites/') && url.includes('/pages') && !url.includes('/pages/')) {
          window.fetch = origFetch;
          try {
            const clone = res.clone();
            const json = await clone.json().catch(() => null);
            window.__phase1CreatePageCapture = {
              done: true,
              ok: res.ok,
              status: res.status,
              pageId: json?.data?.page?.id || json?.data?.id || null,
              error: json?.error?.message || json?.error?.code || null,
            };
          } catch (err) {
            window.__phase1CreatePageCapture = { done: true, ok: res.ok, status: res.status, pageId: null, error: String(err) };
          }
        }
        return res;
      };
    })()`);
    await cdp.click('[data-testid="page-create-primary-submit"]');
    let createdPageIdFromApi = null;
    try {
      await waitForCondition(async () => {
        const state = await cdp.evaluate(`(() => ({
          pathname: window.location.pathname,
          editorReady: Boolean(document.querySelector('[data-testid="editor-save-page"]')),
          capture: window.__phase1CreatePageCapture || null,
        }))()`);
        if (state.capture?.done && !state.capture.ok) {
          throw new Error(`POST /pages failed with HTTP ${state.capture.status}: ${state.capture.error || 'unknown error'}`);
        }
        if (state.capture?.pageId) {
          createdPageIdFromApi = state.capture.pageId;
        }
        if (state.editorReady && /^\/pages\/[^/]+\/edit$/.test(state.pathname)) {
          return true;
        }
        return Boolean(state.capture?.done && state.capture.ok && state.capture.pageId);
      }, { timeoutMs: 45000, intervalMs: 200, label: 'page create API response or visual editor ready' });
    } catch (err) {
      const visibleError = await cdp.evaluate(`(() => {
        const alerts = Array.from(document.querySelectorAll('[role="alert"], [data-testid*="error"], .text-red-600, .text-rose-600'))
          .map((el) => (el.textContent || '').trim())
          .filter(Boolean);
        const btn = document.querySelector('[data-testid="page-create-primary-submit"]');
        return {
          pathname: window.location.pathname,
          visibleErrors: alerts.slice(0, 5),
          buttonState: btn ? {
            disabled: btn.disabled,
            canSubmit: btn.getAttribute('data-can-submit'),
            blocker: btn.getAttribute('data-blocker'),
            actionStatus: btn.getAttribute('data-action-status'),
          } : null,
          capture: window.__phase1CreatePageCapture || null,
        };
      })()`).catch(() => null);
      throw new Error(`${err.message} | adminPageDiagnostics=${JSON.stringify(visibleError)}`);
    }
    const currentHref = await cdp.evaluate(`window.location.href`);
    const targetEditorUrl = /^\/pages\/[^/]+\/edit$/.test(new URL(currentHref).pathname)
      ? (() => { const u = new URL(currentHref); u.searchParams.delete('focus'); return u.toString(); })()
      : `${adminOrigin}/pages/${encodeURIComponent(createdPageIdFromApi)}/edit`;
    const pageEditorUrl = targetEditorUrl;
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
    }

    if (enabledTests.has(3)) {
    // =========================================================================
    // TEST 3: PHASE 2 COMPONENT CONTRACT IMPORT (AUTH, ATOMIC 422, 10-COMPONENT SYNC, NO SELF-APPROVAL, VERSION CONFLICT)
    // =========================================================================
    console.log('[test 3] Running Phase 2 component contract import checks (live Postgres)...');
    await cdp.goto(`${adminOrigin}/settings`);

    const issueServiceKey = async (label, permissions) => {
      const res = await cdp.evaluate(`(async () => {
        const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/settings`)}, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            action: 'issue-admin-api-key',
            label: ${JSON.stringify(label)},
            scope: {
              version: 1,
              revision: 1,
              mode: 'selected-sites',
              siteIds: [${JSON.stringify(phase2SiteId)}],
              permissions: ${JSON.stringify(permissions)},
              expiresAt: null,
            },
          }),
        });
        return { status: r.status, body: await r.json().catch(() => null) };
      })()`);
      assert.equal(res.status, 200, `Failed to issue service key "${label}": ${JSON.stringify(res)}`);
      const issued = res.body?.data?.issuedKey?.adminApiKey;
      assert(typeof issued === 'string' && issued.length > 0, `Missing issuedKey.adminApiKey for "${label}"`);
      return issued;
    };

    const sitesOnlyKey = await issueServiceKey('Phase 2 E2E sites.configure only', ['sites.configure']);
    const fullSyncKey = await issueServiceKey('Phase 2 E2E contract sync', ['sites.configure', 'pages.edit']);

    const contractMod = await import(pathToFileURL(join(FRONTEND_ROOT, 'src/lib/backy-component-contract.mjs')).href);
    const fullSyncPayload = contractMod.buildBackySyncPayload();
    assert.equal(fullSyncPayload.components.length, 10, 'Expected 10 components in frontend contract');

    const importEndpoint = `${apiOrigin}/api/admin/sites/${encodeURIComponent(phase2SiteId)}/frontend-design`;
    const getPhase2ComponentCount = () => (
      storageMode === 'demo'
        ? null
        : Number(queryPsql(databaseUrl, `SELECT count(*) FROM public.interactive_components WHERE site_id = ${sqlLiteral(phase2SiteId)};`))
    );
    const getPhase2FrontendDesignJson = async () => {
      const res = await cdp.evaluate(`(async () => {
        const r = await fetch(${JSON.stringify(importEndpoint)}, { credentials: 'include' });
        return { status: r.status, body: await r.json().catch(() => null) };
      })()`);
      assert.equal(res.status, 200, `Failed to read phase2 frontendDesign: ${JSON.stringify(res)}`);
      return JSON.stringify(res.body?.data?.frontendDesign || null);
    };

    // 3a. sites.configure-only key -> 403
    {
      const res = await fetch(importEndpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-backy-admin-key': sitesOnlyKey,
        },
        body: JSON.stringify(fullSyncPayload),
      });
      assert.equal(res.status, 403, `Expected 403 for sites.configure-only key, got ${res.status}`);
    }

    // 3b. Contract with one bad component -> 422, interactive_components count unchanged, frontendDesign unchanged
    {
      const countBefore = getPhase2ComponentCount();
      if (countBefore !== null) assert.equal(countBefore, 0, `Expected 0 components before bad import, got ${countBefore}`);
      const designBefore = await getPhase2FrontendDesignJson();

      const badPayload = {
        action: 'import-frontend-contract',
        frontendDesign: {
          status: 'connected',
          source: { type: 'custom-frontend', label: 'bad-contract-should-not-persist' },
        },
        components: [
          fullSyncPayload.components[0],
          {
            componentKey: 'devansh.invalid.component',
            version: '1.0.0',
            displayName: 'Invalid Component',
            propsSchema: {
              type: 'object',
              properties: {
                mode: { type: 'string', enum: ['a', 'b'] },
              },
            },
            controls: [{ key: 'mode', label: 'Mode', type: 'number' }],
            defaultProps: { mode: 'invalid' },
          },
        ],
      };

      const res = await fetch(importEndpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-backy-admin-key': fullSyncKey,
        },
        body: JSON.stringify(badPayload),
      });
      const body = await res.json().catch(() => null);
      assert.equal(res.status, 422, `Expected 422 for bad component contract, got ${res.status}: ${JSON.stringify(body)}`);
      assert.equal(body?.error?.code, 'FRONTEND_COMPONENT_CONTRACT_INVALID');
      assert(Array.isArray(body?.error?.issues) && body.error.issues.length >= 1, `Expected structured issues: ${JSON.stringify(body)}`);

      const countAfter = getPhase2ComponentCount();
      if (countAfter !== null) assert.equal(countAfter, countBefore, `interactive_components count changed after 422: before=${countBefore} after=${countAfter}`);
      const designAfter = await getPhase2FrontendDesignJson();
      assert.equal(designAfter, designBefore, 'frontendDesign changed after 422 bad component import');
    }

    // 3c. Full 10-component sync via tools/backy-sync.mjs -> 10 created, pending review (in_review/disabled);
    //     approve one via admin session; second identical sync -> 0 created, 0 updated, 10 unchanged & reviewStatus preserved
    {
      const syncOutput = execFileSync(
        process.execPath,
        [join(FRONTEND_ROOT, 'tools/backy-sync.mjs')],
        {
          cwd: FRONTEND_ROOT,
          encoding: 'utf8',
          env: {
            PATH: BASE_PATH,
            BACKY_SYNC_KEY: fullSyncKey,
            BACKY_SITE_ID: phase2SiteId,
            BACKY_ADMIN_API_BASE_URL: `${apiOrigin}/api`,
          },
        },
      );
      assert(syncOutput.includes('created: 10'), `Expected "created: 10" from backy-sync.mjs, got: ${syncOutput}`);

      const countAfterSync = getPhase2ComponentCount();
      if (countAfterSync !== null) assert.equal(countAfterSync, 10, `Expected 10 interactive_components rows, got ${countAfterSync}`);

      const listed = await cdp.evaluate(`(async () => {
        const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${encodeURIComponent(phase2SiteId)}/interactive-components?limit=50`)}, { credentials: 'include' });
        return { status: r.status, body: await r.json().catch(() => null) };
      })()`);
      assert.equal(listed.status, 200, `Failed to list imported components: ${JSON.stringify(listed)}`);
      const items = listed.body?.data?.components || [];
      assert.equal(items.length, 10, `Expected 10 listed components, got ${items.length}`);
      for (const item of items) {
        assert.equal(item.reviewStatus, 'in_review', `Imported component ${item.componentKey} must not self-approve; got reviewStatus=${item.reviewStatus}`);
        assert.equal(item.status, 'disabled', `Imported component ${item.componentKey} must land disabled until approved; got status=${item.status}`);
      }

      // Approve one component via admin session
      const approveRes = await cdp.evaluate(`(async () => {
        const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${encodeURIComponent(phase2SiteId)}/interactive-components/devansh.site.navigation/1.0.0/review`)}, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'approve' }),
        });
        return { status: r.status, body: await r.json().catch(() => null) };
      })()`);
      assert.equal(approveRes.status, 200, `Admin approval failed: ${JSON.stringify(approveRes)}`);
      assert.equal(approveRes.body?.data?.component?.reviewStatus, 'approved');
      assert.equal(approveRes.body?.data?.component?.status, 'active');

      // Second identical sync -> 0 created, 0 updated, 10 unchanged, stored reviewStatus preserved
      const secondRes = await fetch(importEndpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-backy-admin-key': fullSyncKey,
        },
        body: JSON.stringify(fullSyncPayload),
      });
      const secondBody = await secondRes.json().catch(() => null);
      assert.equal(secondRes.status, 200, `Second identical sync failed: ${secondRes.status} ${JSON.stringify(secondBody)}`);
      assert.equal(secondBody?.data?.importedComponents?.created, 0, `Expected 0 created on identical re-sync: ${JSON.stringify(secondBody)}`);
      assert.equal(secondBody?.data?.importedComponents?.updated, 0, `Expected 0 updated on identical re-sync: ${JSON.stringify(secondBody)}`);
      assert.equal(secondBody?.data?.importedComponents?.unchanged, 10, `Expected 10 unchanged on identical re-sync: ${JSON.stringify(secondBody)}`);

      const navAfterResync = await cdp.evaluate(`(async () => {
        const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${encodeURIComponent(phase2SiteId)}/interactive-components/devansh.site.navigation/1.0.0`)}, { credentials: 'include' });
        return { status: r.status, body: await r.json().catch(() => null) };
      })()`);
      assert.equal(navAfterResync.status, 200);
      assert.equal(navAfterResync.body?.data?.component?.reviewStatus, 'approved', 'Identical re-sync must preserve stored reviewStatus');
      assert.equal(navAfterResync.body?.data?.component?.status, 'active', 'Identical re-sync must preserve stored status');
    }

    // 3d. Changed schema/defaultProps at same version -> 422 "changed without version bump", nothing written
    {
      const countBefore = getPhase2ComponentCount();
      const designBefore = await getPhase2FrontendDesignJson();
      const conflictPayload = JSON.parse(JSON.stringify(fullSyncPayload));
      conflictPayload.frontendDesign.source.label = 'conflict-should-not-write';
      conflictPayload.components[0].defaultProps.brand = 'Mutated Without Version Bump';

      const conflictRes = await fetch(importEndpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-backy-admin-key': fullSyncKey,
        },
        body: JSON.stringify(conflictPayload),
      });
      const conflictBody = await conflictRes.json().catch(() => null);
      assert.equal(conflictRes.status, 422, `Expected 422 on version conflict, got ${conflictRes.status}: ${JSON.stringify(conflictBody)}`);
      const conflictIssues = conflictBody?.error?.issues || [];
      assert(
        conflictIssues.some(
          (issue) =>
            issue.componentKey === conflictPayload.components[0].componentKey &&
            issue.reason === 'changed without version bump',
        ),
        `Expected "changed without version bump" issue, got: ${JSON.stringify(conflictIssues)}`,
      );

      const countAfter = getPhase2ComponentCount();
      if (countAfter !== null) assert.equal(countAfter, countBefore, 'interactive_components count changed after version conflict 422');
      const designAfter = await getPhase2FrontendDesignJson();
      assert.equal(designAfter, designBefore, 'frontendDesign changed after version conflict 422');
    }

    // 3e. Explicit adoption path (--adopt): pre-seed an active/approved 1.0.0 component with an older schema,
    //     verify without --adopt -> 422, --adopt with stale fingerprint -> 409, and backy:sync --adopt -> 200
    //     preserving active/approved status and recording an admin audit entry.
    {
      const adoptTargetKey = 'devansh.photography.contact-sheet';
      const patchOlderRes = await cdp.evaluate(`(async () => {
        const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${encodeURIComponent(phase2SiteId)}/interactive-components/${adoptTargetKey}/1.0.0`)}, {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            status: 'active',
            reviewStatus: 'approved',
            controls: [{ key: 'legacyTitle', label: 'Legacy Title', type: 'text' }],
            dependencyMetadata: {
              propsSchema: {
                type: 'object',
                properties: { legacyTitle: { type: 'string' } },
              },
              defaultProps: { legacyTitle: 'Legacy Contact Sheet' },
            },
          }),
        });
        return { status: r.status, body: await r.json().catch(() => null) };
      })()`);
      assert.equal(patchOlderRes.status, 200, `Failed to pre-seed legacy active/approved component: ${JSON.stringify(patchOlderRes)}`);
      assert.equal(patchOlderRes.body?.data?.component?.status, 'active');
      assert.equal(patchOlderRes.body?.data?.component?.reviewStatus, 'approved');

      const designBeforeAdopt = await getPhase2FrontendDesignJson();

      // Without --adopt -> 422
      const withoutAdoptRes = await fetch(importEndpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-backy-admin-key': fullSyncKey,
        },
        body: JSON.stringify(fullSyncPayload),
      });
      assert.equal(withoutAdoptRes.status, 422, `Expected 422 without --adopt, got ${withoutAdoptRes.status}`);
      assert.equal(await getPhase2FrontendDesignJson(), designBeforeAdopt, 'frontendDesign changed after 422 without --adopt');

      // With --adopt + stale fingerprint -> 409, nothing written
      const staleAdoptRes = await fetch(importEndpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-backy-admin-key': fullSyncKey,
        },
        body: JSON.stringify({
          ...fullSyncPayload,
          adopt: true,
          adoptFingerprints: { [`${adoptTargetKey}@1.0.0`]: '0'.repeat(64) },
        }),
      });
      const staleAdoptBody = await staleAdoptRes.json().catch(() => null);
      assert.equal(staleAdoptRes.status, 409, `Expected 409 on stale adopt fingerprint, got ${staleAdoptRes.status}: ${JSON.stringify(staleAdoptBody)}`);
      assert.equal(staleAdoptBody?.error?.code, 'FRONTEND_COMPONENT_ADOPT_CONFLICT');
      assert.equal(await getPhase2FrontendDesignJson(), designBeforeAdopt, 'frontendDesign changed after 409 stale adopt');

      // Dry-run diff via CLI
      const adoptDryRunOutput = execFileSync(
        process.execPath,
        [join(FRONTEND_ROOT, 'tools/backy-sync.mjs'), '--adopt', '--dry-run'],
        {
          cwd: FRONTEND_ROOT,
          encoding: 'utf8',
          env: {
            PATH: BASE_PATH,
            BACKY_SYNC_KEY: fullSyncKey,
            BACKY_SITE_ID: phase2SiteId,
            BACKY_ADMIN_API_BASE_URL: `${apiOrigin}/api`,
          },
        },
      );
      assert(adoptDryRunOutput.includes(`[ADOPT]     ${adoptTargetKey}@1.0.0`), `Expected [ADOPT] diff line in --adopt --dry-run, got: ${adoptDryRunOutput}`);

      // Actual --adopt sync via CLI -> 200, updates schema while preserving active/approved
      const adoptOutput = execFileSync(
        process.execPath,
        [join(FRONTEND_ROOT, 'tools/backy-sync.mjs'), '--adopt'],
        {
          cwd: FRONTEND_ROOT,
          encoding: 'utf8',
          env: {
            PATH: BASE_PATH,
            BACKY_SYNC_KEY: fullSyncKey,
            BACKY_SITE_ID: phase2SiteId,
            BACKY_ADMIN_API_BASE_URL: `${apiOrigin}/api`,
          },
        },
      );
      assert(adoptOutput.includes('updated: 1'), `Expected "updated: 1" from backy-sync.mjs --adopt, got: ${adoptOutput}`);

      const afterAdopt = await cdp.evaluate(`(async () => {
        const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${encodeURIComponent(phase2SiteId)}/interactive-components/${adoptTargetKey}/1.0.0`)}, { credentials: 'include' });
        return { status: r.status, body: await r.json().catch(() => null) };
      })()`);
      assert.equal(afterAdopt.status, 200);
      const adoptedComp = afterAdopt.body?.data?.component;
      assert.equal(adoptedComp?.status, 'active', 'Adoption must preserve stored active status');
      assert.equal(adoptedComp?.reviewStatus, 'approved', 'Adoption must preserve stored approved reviewStatus');
      assert(!adoptedComp?.dependencyMetadata?.propsSchema?.properties?.legacyTitle, 'Adopted component should have new propsSchema, not legacyTitle');

      const auditRes = await cdp.evaluate(`(async () => {
        const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/audit-logs?siteId=${encodeURIComponent(phase2SiteId)}&action=interactiveComponent.adopt&limit=50`)}, { credentials: 'include' });
        return { status: r.status, body: await r.json().catch(() => null) };
      })()`);
      assert.equal(auditRes.status, 200, `Failed to query admin audit logs: ${JSON.stringify(auditRes)}`);
      const matchingAdoptLogs = (auditRes.body?.data?.logs || []).filter(
        (entry) => entry?.action === 'interactiveComponent.adopt' && entry?.metadata?.componentKey === adoptTargetKey,
      );
      assert.equal(
        matchingAdoptLogs.length,
        1,
        `Expected 1 interactiveComponent.adopt audit log entry for ${adoptTargetKey}, got ${matchingAdoptLogs.length}: ${JSON.stringify(auditRes.body)}`,
      );
    }

    console.log('[test 3] PASS: Phase 2 component contract import (403 auth, atomic 422, 10-component sync + no self-approval + idempotent re-sync, 422 version conflict, --adopt 422/409/200 + audit) verified.');
    }

    if (enabledTests.has(4)) {
    // =========================================================================
    // TEST 4: PHASE 3 REUSABLE SECTIONS (Sync, Detach, Draft, 409 Stale Preview, Live Revalidation)
    // =========================================================================
    console.log('[test 4] Running Phase 3 reusable sections E2E...');
    const p3Suffix = randomUUID().slice(0, 8);
    const sectionSlug = `phase3-banner-${p3Suffix}`;
    const sectionName = `Phase 3 Banner ${p3Suffix}`;
    const v1Text = `Phase3 Reusable Banner v1 ${p3Suffix}`;
    const v2Text = `Phase3 Reusable Banner v2 ${p3Suffix}`;
    const v3Text = `Phase3 Reusable Banner v3 ${p3Suffix}`;
    const sectionRootId = `p3-root-${p3Suffix}`;
    const makeSectionContent = (bannerText) => ({
      canvasSize: { width: 1200, height: 320 },
      elements: [
        {
          id: sectionRootId,
          type: 'section',
          name: sectionName,
          x: 0,
          y: 0,
          width: 1200,
          height: 320,
          zIndex: 1,
          props: { content: bannerText },
          styles: { backgroundColor: '#ffffff', padding: 32 },
          children: [
            {
              id: `p3-heading-${p3Suffix}`,
              type: 'heading',
              name: 'Banner heading',
              parentId: sectionRootId,
              x: 40,
              y: 40,
              width: 800,
              height: 64,
              zIndex: 2,
              props: { content: bannerText, level: 'h2' },
              styles: { fontSize: 32, fontWeight: 700, color: '#111827' },
            },
          ],
        },
      ],
    });

    // 4a. Create reusable section v1
    const createSectionRes = await cdp.evaluate(`(async () => {
      const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${encodeURIComponent(siteId)}/reusable-sections`)}, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: ${JSON.stringify(sectionName)},
          slug: ${JSON.stringify(sectionSlug)},
          description: 'Phase 3 E2E reusable section',
          category: 'general',
          status: 'active',
          tags: ['phase-3'],
          content: ${JSON.stringify(makeSectionContent(v1Text))},
        }),
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    })()`);
    assert(
      createSectionRes.status === 200 || createSectionRes.status === 201,
      `Failed to create reusable section: ${JSON.stringify(createSectionRes)}`,
    );
    const createdSection = createSectionRes.body?.data?.section;
    assert(createdSection?.id, `Missing created reusable section ID: ${JSON.stringify(createSectionRes)}`);

    const makeInstanceElement = (instanceId, y, mode) => ({
      id: instanceId,
      type: 'section',
      name: `${sectionName} (${mode})`,
      x: 0,
      y,
      width: 1200,
      height: 320,
      zIndex: y === 0 ? 1 : 2,
      props: {
        content: v1Text,
        reusableSection: {
          mode,
          siteId,
          sectionId: createdSection.id,
          slug: createdSection.slug,
          name: createdSection.name,
          sourceUpdatedAt: createdSection.updatedAt,
          rootIndex: 0,
          sourceElementId: sectionRootId,
        },
      },
      styles: { backgroundColor: '#ffffff', padding: 32 },
      children: [
        {
          id: `${instanceId}-heading`,
          type: 'heading',
          name: 'Banner heading',
          parentId: instanceId,
          x: 40,
          y: 40,
          width: 800,
          height: 64,
          zIndex: 2,
          props: { content: v1Text, level: 'h2' },
          styles: { fontSize: 32, fontWeight: 700, color: '#111827' },
        },
      ],
    });

    // 4b. Create published page (1 linked + 1 detached), draft page (1 linked), and published blog post (1 linked)
    const pubPageSlug = `phase3-pub-page-${p3Suffix}`;
    const draftPageSlug = `phase3-draft-page-${p3Suffix}`;
    const pubPostSlug = `phase3-pub-post-${p3Suffix}`;

    const createPubPageRes = await cdp.evaluate(`(async () => {
      const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${encodeURIComponent(siteId)}/pages`)}, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: ${JSON.stringify(`Phase 3 Published Page ${p3Suffix}`)},
          slug: ${JSON.stringify(pubPageSlug)},
          status: 'published',
          content: {
            canvasSize: { width: 1200, height: 800 },
            elements: [
              ${JSON.stringify(makeInstanceElement(`p3-pub-linked-${p3Suffix}`, 0, 'synced'))},
              ${JSON.stringify(makeInstanceElement(`p3-pub-detached-${p3Suffix}`, 360, 'detached'))},
            ],
          },
        }),
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    })()`);
    assert(
      createPubPageRes.status === 200 || createPubPageRes.status === 201,
      `Failed to create published page for Test 4: ${JSON.stringify(createPubPageRes)}`,
    );
    const pubPageId = createPubPageRes.body?.data?.page?.id;
    assert(pubPageId, `Missing pubPageId: ${JSON.stringify(createPubPageRes)}`);

    const createDraftPageRes = await cdp.evaluate(`(async () => {
      const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${encodeURIComponent(siteId)}/pages`)}, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: ${JSON.stringify(`Phase 3 Draft Page ${p3Suffix}`)},
          slug: ${JSON.stringify(draftPageSlug)},
          status: 'draft',
          content: {
            canvasSize: { width: 1200, height: 480 },
            elements: [${JSON.stringify(makeInstanceElement(`p3-draft-linked-${p3Suffix}`, 0, 'synced'))}],
          },
        }),
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    })()`);
    assert(
      createDraftPageRes.status === 200 || createDraftPageRes.status === 201,
      `Failed to create draft page for Test 4: ${JSON.stringify(createDraftPageRes)}`,
    );
    const draftPageId = createDraftPageRes.body?.data?.page?.id;
    assert(draftPageId, `Missing draftPageId: ${JSON.stringify(createDraftPageRes)}`);

    const createPubPostRes = await cdp.evaluate(`(async () => {
      const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${encodeURIComponent(siteId)}/blog`)}, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: ${JSON.stringify(`Phase 3 Published Post ${p3Suffix}`)},
          slug: ${JSON.stringify(pubPostSlug)},
          excerpt: 'Phase 3 reusable section blog post test',
          status: 'published',
          content: {
            canvasSize: { width: 1200, height: 480 },
            elements: [${JSON.stringify(makeInstanceElement(`p3-post-linked-${p3Suffix}`, 0, 'synced'))}],
          },
        }),
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    })()`);
    assert(
      createPubPostRes.status === 200 || createPubPostRes.status === 201,
      `Failed to create published post for Test 4: ${JSON.stringify(createPubPostRes)}`,
    );
    const pubPostId = createPubPostRes.body?.data?.post?.id;
    assert(pubPostId, `Missing pubPostId: ${JSON.stringify(createPubPostRes)}`);

    // 4c. Verify Blog Write mode shows the Layout hint
    await cdp.goto(`${adminOrigin}/blog/${pubPostId}`);
    await waitForCondition(
      () => cdp.evaluate(`(() => {
        const el = document.querySelector('[data-testid="blog-write-reusable-section-hint"]');
        return Boolean(el && (el.textContent || '').includes('To insert a saved section, switch to Layout'));
      })()`),
      { timeoutMs: 25000, label: 'blog write mode saved section hint' },
    );

    // 4d. Verify initial live render on frontend (published page & post render v1; draft page is 404)
    const p3PubPageUrl = `${frontendOrigin}/${pubPageSlug}`;
    const p3DraftPageUrl = `${frontendOrigin}/${draftPageSlug}`;
    const p3PubPostUrl = `${frontendOrigin}/blog/${pubPostSlug}`;
    checkedUrls.push(p3PubPageUrl, p3DraftPageUrl, p3PubPostUrl);

    await verifyFrontendHttp(
      p3PubPageUrl,
      ({ status, text }) => status === 200 && text.includes(v1Text),
      { label: `initial published page ${pubPageSlug} renders v1` },
    );
    await verifyFrontendHttp(
      p3PubPostUrl,
      ({ status, text }) => status === 200 && text.includes(v1Text),
      { label: `initial published post ${pubPostSlug} renders v1` },
    );
    const initialDraftRes = await fetch(p3DraftPageUrl);
    assert.equal(initialDraftRes.status, 404, `Draft page should be 404 before propagation, got ${initialDraftRes.status}`);

    // 4e. Edit & save reusable section -> v2 (live targets must NOT auto-update yet)
    const patchV2Res = await cdp.evaluate(`(async () => {
      const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${encodeURIComponent(siteId)}/reusable-sections/${createdSection.id}`)}, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: ${JSON.stringify(makeSectionContent(v2Text))} }),
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    })()`);
    assert.equal(patchV2Res.status, 200, `Failed to update reusable section to v2: ${JSON.stringify(patchV2Res)}`);

    const beforePropPage = await fetch(p3PubPageUrl);
    const beforePropPageHtml = await beforePropPage.text();
    assert(beforePropPageHtml.includes(v1Text) && !beforePropPageHtml.includes(v2Text), 'Published page must still render v1 before propagation');

    // 4f. Open /reusable-sections?sectionId=... and verify inline stale badge outside collapsed panel
    await cdp.goto(`${adminOrigin}/reusable-sections?sectionId=${encodeURIComponent(createdSection.id)}`);
    await waitForCondition(
      () => cdp.evaluate(`(() => {
        const badge = document.querySelector('[data-testid="reusable-section-stale-badge"]');
        const details = document.querySelector('[data-testid="reusable-sections-workflows-details"]');
        return Boolean(badge && (badge.textContent || '').includes('3 linked copies are out of date') && details && !details.open);
      })()`),
      { timeoutMs: 25000, label: 'inline stale badge visible outside collapsed workflows panel' },
    );

    // Click "Review & update" -> opens workflows panel and runs dry-run preview
    await cdp.click('[data-testid="reusable-section-stale-review"]');
    await waitForCondition(
      () => cdp.evaluate(`(() => {
        const preview = document.querySelector('[data-testid="reusable-section-propagation-preview"]');
        const liveWarning = document.querySelector('[data-testid="reusable-section-propagation-live-warning"]');
        return Boolean(preview && liveWarning);
      })()`),
      { timeoutMs: 25000, label: 'propagation preview with published-target live warning' },
    );

    const previewCheck = await cdp.evaluate(`(() => {
      const pubPageRow = document.querySelector('[data-testid="reusable-section-propagation-target-page-${pubPageId}"]')?.textContent || '';
      const draftPageRow = document.querySelector('[data-testid="reusable-section-propagation-target-page-${draftPageId}"]')?.textContent || '';
      const pubPostRow = document.querySelector('[data-testid="reusable-section-propagation-target-post-${pubPostId}"]')?.textContent || '';
      const liveWarning = document.querySelector('[data-testid="reusable-section-propagation-live-warning"]')?.textContent || '';
      return { pubPageRow, draftPageRow, pubPostRow, liveWarning };
    })()`);
    assert(previewCheck.liveWarning.includes('will change the live site'), `Expected live-site warning in preview: ${JSON.stringify(previewCheck)}`);
    assert(
      previewCheck.pubPageRow.includes('published') &&
        previewCheck.pubPageRow.includes('will change the live site') &&
        previewCheck.pubPageRow.includes('1 refreshed, 1 detached skipped'),
      `Unexpected published page preview row: ${previewCheck.pubPageRow}`,
    );
    assert(
      previewCheck.pubPostRow.includes('published') &&
        previewCheck.pubPostRow.includes('will change the live site') &&
        previewCheck.pubPostRow.includes('1 refreshed, 0 detached skipped'),
      `Unexpected published post preview row: ${previewCheck.pubPostRow}`,
    );
    assert(
      previewCheck.draftPageRow.includes('draft') &&
        !previewCheck.draftPageRow.includes('will change the live site') &&
        previewCheck.draftPageRow.includes('1 refreshed, 0 detached skipped'),
      `Unexpected draft page preview row: ${previewCheck.draftPageRow}`,
    );

    // 4g. Stale-preview 409 case: edit section again -> v3, then click Refresh instances -> 409
    const patchV3Res = await cdp.evaluate(`(async () => {
      const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${encodeURIComponent(siteId)}/reusable-sections/${createdSection.id}`)}, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: ${JSON.stringify(makeSectionContent(v3Text))} }),
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    })()`);
    assert.equal(patchV3Res.status, 200, `Failed to update reusable section to v3: ${JSON.stringify(patchV3Res)}`);

    await cdp.click('[data-testid="reusable-section-workflow-refresh-instances"]');
    await waitForCondition(
      () => cdp.evaluate(`(() => {
        const preview = document.querySelector('[data-testid="reusable-section-propagation-preview"]');
        const conflict = document.querySelector('[data-testid="reusable-section-propagation-conflict"]');
        const rerun = document.querySelector('[data-testid="reusable-section-propagation-rerun"]');
        return Boolean(
          preview &&
          conflict &&
          rerun &&
          (conflict.textContent || '').includes('This section or its pages changed since the preview — run the preview again')
        );
      })()`),
      { timeoutMs: 25000, label: '409 stale-preview conflict prompt with old preview kept visible' },
    );

    // Confirm nothing was written on 409
    const after409Page = await fetch(p3PubPageUrl);
    const after409PageHtml = await after409Page.text();
    assert(
      after409PageHtml.includes(v1Text) && !after409PageHtml.includes(v2Text) && !after409PageHtml.includes(v3Text),
      '409 conflict must not write any changes to published page',
    );

    // 4h. One-click re-dry-run -> then apply
    await cdp.click('[data-testid="reusable-section-propagation-rerun"]');
    await waitForCondition(
      () => cdp.evaluate(`(() => {
        const conflict = document.querySelector('[data-testid="reusable-section-propagation-conflict"]');
        const refreshBtn = document.querySelector('[data-testid="reusable-section-workflow-refresh-instances"]');
        return !conflict && Boolean(refreshBtn && !refreshBtn.disabled);
      })()`),
      { timeoutMs: 25000, label: 'conflict cleared and refresh button enabled after re-dry-run' },
    );

    await cdp.click('[data-testid="reusable-section-workflow-refresh-instances"]');
    await waitForCondition(
      () => cdp.evaluate(`!document.querySelector('[data-testid="reusable-section-propagation-preview"]') && !document.querySelector('[data-testid="reusable-section-stale-badge"]')`),
      { timeoutMs: 25000, label: 'propagation apply completed and stale badge cleared' },
    );

    // 4i. Verify live site updated WITHOUT republishing, detached copy stayed v1, draft page updated in DB but stays draft & 404
    await verifyFrontendHttp(
      p3PubPageUrl,
      ({ status, text }) => status === 200 && text.includes(v3Text) && text.includes(v1Text),
      { label: `published page ${pubPageSlug} renders v3 for linked copy and retains v1 for detached copy` },
    );
    await verifyFrontendHttp(
      p3PubPostUrl,
      ({ status, text }) => status === 200 && text.includes(v3Text) && !text.includes(v1Text),
      { label: `published blog post ${pubPostSlug} renders v3 without republishing` },
    );

    const draftAfterRes = await cdp.evaluate(`(async () => {
      const r = await fetch(${JSON.stringify(`${apiOrigin}/api/admin/sites/${encodeURIComponent(siteId)}/pages/${draftPageId}`)}, { credentials: 'include' });
      return { status: r.status, body: await r.json().catch(() => null) };
    })()`);
    assert.equal(draftAfterRes.status, 200, `Failed to fetch draft page after propagation: ${JSON.stringify(draftAfterRes)}`);
    const draftPageAfter = draftAfterRes.body?.data?.page;
    assert.equal(draftPageAfter?.status, 'draft', `Draft page must stay draft after propagation, got: ${draftPageAfter?.status}`);
    assert(
      JSON.stringify(draftPageAfter?.content || {}).includes(v3Text),
      `Draft page content should be updated to v3 after propagation`,
    );
    const draftFrontendAfter = await fetch(p3DraftPageUrl);
    assert.equal(draftFrontendAfter.status, 404, `Draft page must still be 404 on frontend after propagation, got ${draftFrontendAfter.status}`);

    console.log('[test 4] PASS: Phase 3 reusable sections (inline stale badge, published/draft preview + detached count, 409 stale-preview recovery, live ISR propagation without republish, detached untouched, draft stays draft/404) verified.');
    }

    console.log(JSON.stringify({
      ok: true,
      tests: [
        { name: 'blog-post-publish-edit-withdraw', status: 'PASS' },
        { name: 'page-3-registered-components-publish-edit-withdraw', status: 'PASS' },
        { name: 'phase2-component-contract-import', status: 'PASS' },
        { name: 'reusable-section-sync-and-detach', status: 'PASS' },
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
