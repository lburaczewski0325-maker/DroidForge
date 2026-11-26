import fs from 'node:fs';
import path from 'node:path';
import type { SigningKeyMaterial } from '../engine/apkPackager';
import { buildNativeApkBundle, generateKotlinSourceFiles } from '../engine/builderPipeline';
import type { BuiltAppRecord } from '../engine/types';

const DATA_ROOT = path.resolve(process.cwd(), 'data', 'builds');
const REGISTRY_FILE = path.join(DATA_ROOT, 'registry.json');

function ensureSafeAppDir(appId: string): string {
  if (!/^[a-zA-Z0-9_-]{3,64}$/.test(appId)) {
    throw new Error('Invalid application identifier.');
  }
  const dir = path.resolve(DATA_ROOT, appId);
  if (!dir.startsWith(DATA_ROOT + path.sep)) {
    throw new Error('Path traversal rejected.');
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function readRegistry(): BuiltAppRecord[] {
  if (!fs.existsSync(REGISTRY_FILE)) return [];
  try {
    const raw = fs.readFileSync(REGISTRY_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BuiltAppRecord[]) : [];
  } catch {
    return [];
  }
}

function writeRegistry(records: BuiltAppRecord[]): void {
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  fs.writeFileSync(REGISTRY_FILE, JSON.stringify(records, null, 2), 'utf8');
}

export function saveBuiltAppArtifacts(
  record: BuiltAppRecord,
  signedApk: Buffer,
  unsignedApk: Buffer,
  keyMaterial: SigningKeyMaterial,
): void {
  const dir = ensureSafeAppDir(record.id);
  fs.writeFileSync(path.join(dir, 'latest-signed.apk'), signedApk);
  fs.writeFileSync(path.join(dir, 'latest-unsigned.apk'), unsignedApk);
  fs.writeFileSync(path.join(dir, 'keystore.p12'), Buffer.from(keyMaterial.pkcs12Base64, 'base64'));
  fs.writeFileSync(path.join(dir, 'keystore.json'), JSON.stringify(keyMaterial, null, 2), { mode: 0o600 });

  const existing = readRegistry();
  const idx = existing.findIndex((r) => r.id === record.id);
  if (idx >= 0) {
    existing[idx] = record;
  } else {
    existing.unshift(record);
  }
  writeRegistry(existing);
}

export function listBuiltApps(): BuiltAppRecord[] {
  ensureSeededApps();
  return readRegistry();
}

export function getBuiltApp(appId: string): BuiltAppRecord | null {
  ensureSeededApps();
  return readRegistry().find((r) => r.id === appId) ?? null;
}

export function getAppKeyMaterial(appId: string): SigningKeyMaterial | null {
  const dir = ensureSafeAppDir(appId);
  const ksPath = path.join(dir, 'keystore.json');
  if (!fs.existsSync(ksPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(ksPath, 'utf8')) as SigningKeyMaterial;
  } catch {
    return null;
  }
}

export function getAppArtifactPath(
  appId: string,
  kind: 'signed-apk' | 'unsigned-apk' | 'keystore-p12',
): string | null {
  const dir = ensureSafeAppDir(appId);
  const filename =
    kind === 'signed-apk'
      ? 'latest-signed.apk'
      : kind === 'unsigned-apk'
        ? 'latest-unsigned.apk'
        : 'keystore.p12';
  const full = path.resolve(dir, filename);
  if (!full.startsWith(dir + path.sep) || !fs.existsSync(full)) {
    return null;
  }
  return full;
}

export function deleteBuiltApp(appId: string): boolean {
  const dir = ensureSafeAppDir(appId);
  const existing = readRegistry();
  const next = existing.filter((r) => r.id !== appId);
  if (next.length === existing.length) return false;
  writeRegistry(next);
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

const VAULT_LEDGER_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>VaultLedger</title>
<style>
  :root { --bg:#f8fafc; --card:#ffffff; --ink:#0f172a; --muted:#64748b; --accent:#1d4ed8; --border:#e2e8f0; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--ink); }
  header { background:#0f172a; color:#fff; padding:18px 16px; display:flex; justify-content:space-between; align-items:center; }
  main { padding:16px; max-width:540px; margin:0 auto; }
  .card { background:var(--card); border:1px solid var(--border); border-radius:14px; padding:16px; margin-bottom:14px; }
  .kpi { font-size:28px; font-weight:700; font-variant-numeric:tabular-nums; }
  input, select { width:100%; min-height:44px; padding:10px 12px; border:1px solid var(--border); border-radius:10px; font-size:15px; margin-bottom:10px; }
  button { width:100%; min-height:44px; background:var(--accent); color:#fff; border:none; border-radius:10px; font-weight:600; font-size:15px; cursor:pointer; }
  .row { display:flex; justify-content:space-between; align-items:center; padding:10px 0; border-bottom:1px solid var(--border); }
  .row:last-child { border-bottom:none; }
</style>
</head>
<body>
  <header>
    <div>
      <div style="font-size:17px;font-weight:700;">VaultLedger</div>
      <div style="font-size:12px;color:#94a3b8;">Offline Expense Ledger</div>
    </div>
    <span style="font-size:12px;font-family:monospace;">v1.2.0</span>
  </header>
  <main>
    <div class="card">
      <div style="font-size:12px;color:var(--muted);">Monthly Total</div>
      <div id="total" class="kpi">$0.00</div>
    </div>
    <form id="txForm" class="card">
      <input id="label" placeholder="Merchant or expense note" required />
      <input id="amount" type="number" step="0.01" min="0.01" placeholder="Amount (USD)" required />
      <select id="cat">
        <option value="Supplies">Supplies</option>
        <option value="Travel">Travel</option>
        <option value="Utilities">Utilities</option>
      </select>
      <button type="submit">Log Expense</button>
    </form>
    <div class="card">
      <div style="font-weight:600;margin-bottom:8px;">Recent Entries</div>
      <div id="list"></div>
    </div>
  </main>
  <script>
    const KEY = 'vaultledger_entries_v1';
    function loadEntries() {
      try { return JSON.parse(localStorage.getItem(KEY) || '[{"id":1,"label":"Hardware USB-C Hub","amount":34.50,"cat":"Supplies"}]'); }
      catch { return [{"id":1,"label":"Hardware USB-C Hub","amount":34.50,"cat":"Supplies"}]; }
    }
    let entries = loadEntries();
    function render() {
      const total = entries.reduce((s, e) => s + Number(e.amount), 0);
      document.getElementById('total').textContent = '$' + total.toFixed(2);
      const list = document.getElementById('list');
      list.innerHTML = entries.map(e =>
        '<div class="row"><div><div style="font-weight:500;">' + e.label.replace(/</g,'&lt;') + '</div><div style="font-size:12px;color:#64748b;">' + e.cat + '</div></div><div style="font-family:monospace;font-weight:600;">$' + Number(e.amount).toFixed(2) + '</div></div>'
      ).join('');
      try { localStorage.setItem(KEY, JSON.stringify(entries)); } catch {}
    }
    document.getElementById('txForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const label = document.getElementById('label').value.trim();
      const amount = parseFloat(document.getElementById('amount').value);
      const cat = document.getElementById('cat').value;
      if (!label || isNaN(amount) || amount <= 0) return;
      entries.unshift({ id: Date.now(), label, amount, cat });
      document.getElementById('label').value = '';
      document.getElementById('amount').value = '';
      render();
    });
    render();
  </script>
</body>
</html>`;

const PULSE_TIMER_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>PulseTimer Pro</title>
<style>
  * { box-sizing:border-box; }
  body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:#0f172a; color:#f8fafc; min-height:100vh; display:flex; flex-direction:column; }
  header { padding:18px 16px; border-bottom:1px solid #1e293b; display:flex; justify-content:space-between; align-items:center; }
  main { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:24px; }
  .clock { font-size:56px; font-weight:700; font-family:monospace; font-variant-numeric:tabular-nums; margin:20px 0; }
  .controls { display:flex; gap:12px; width:100%; max-width:320px; }
  button { flex:1; min-height:48px; border-radius:12px; border:none; font-weight:600; font-size:15px; cursor:pointer; }
  .primary { background:#16a34a; color:#fff; }
  .secondary { background:#1e293b; color:#e2e8f0; border:1px solid #334155; }
</style>
</head>
<body>
  <header>
    <span style="font-weight:700;">PulseTimer Pro</span>
    <span style="font-size:12px;color:#94a3b8;">Interval Coach</span>
  </header>
  <main>
    <div style="font-size:13px;color:#94a3b8;">Active Focus Block</div>
    <div id="clock" class="clock">25:00</div>
    <div class="controls">
      <button id="toggleBtn" class="primary">Start</button>
      <button id="resetBtn" class="secondary">Reset</button>
    </div>
  </main>
  <script>
    let sec = 1500, timer = null;
    function draw() {
      const m = String(Math.floor(sec / 60)).padStart(2, '0');
      const s = String(sec % 60).padStart(2, '0');
      document.getElementById('clock').textContent = m + ':' + s;
    }
    document.getElementById('toggleBtn').addEventListener('click', () => {
      if (timer) {
        clearInterval(timer); timer = null;
        document.getElementById('toggleBtn').textContent = 'Start';
      } else {
        document.getElementById('toggleBtn').textContent = 'Pause';
        timer = setInterval(() => {
          if (sec > 0) { sec--; draw(); }
          else { clearInterval(timer); timer = null; }
        }, 1000);
      }
    });
    document.getElementById('resetBtn').addEventListener('click', () => {
      if (timer) { clearInterval(timer); timer = null; }
      sec = 1500;
      document.getElementById('toggleBtn').textContent = 'Start';
      draw();
    });
    draw();
  </script>
</body>
</html>`;

let seededOnce = false;

export function ensureSeededApps(): void {
  if (seededOnce || fs.existsSync(REGISTRY_FILE)) {
    seededOnce = true;
    return;
  }
  seededOnce = true;

  const now = new Date().toISOString();
  const seeds = [
    {
      id: 'app-vaultledger',
      appName: 'VaultLedger Mobile',
      packageName: 'com.droidforge.vaultledger',
      description: 'Offline-first expense & receipt ledger engineered with hardened TLS-only network policy and encrypted keystore signing.',
      targetProfile: 'android-16-samsung' as const,
      themeColor: '#0F172A',
      accentColor: '#1D4ED8',
      permissions: [],
      versionCode: 4,
      versionName: '1.2.0',
      runtimeHtml: VAULT_LEDGER_HTML,
      prompt: 'Offline expense and receipt ledger with local storage persistence and Material 3 layout.',
    },
    {
      id: 'app-pulsetimer',
      appName: 'PulseTimer Pro',
      packageName: 'com.droidforge.pulsetimer',
      description: 'Zero-latency interval and focus timer optimized for Android 16 and Samsung One UI edge-to-edge displays.',
      targetProfile: 'android-16-samsung' as const,
      themeColor: '#0F172A',
      accentColor: '#16A34A',
      permissions: ['android.permission.VIBRATE'],
      versionCode: 8,
      versionName: '2.0.1',
      runtimeHtml: PULSE_TIMER_HTML,
      prompt: 'High-precision interval focus timer with start, pause, reset controls and dark theme.',
    },
  ];

  for (const seed of seeds) {
    const built = buildNativeApkBundle({
      appName: seed.appName,
      packageName: seed.packageName,
      versionCode: seed.versionCode,
      versionName: seed.versionName,
      targetProfile: seed.targetProfile,
      themeColor: seed.themeColor,
      accentColor: seed.accentColor,
      permissions: seed.permissions,
      runtimeHtml: seed.runtimeHtml,
    });

    const sourceFiles = generateKotlinSourceFiles({
      appName: seed.appName,
      packageName: seed.packageName,
      versionCode: seed.versionCode,
      versionName: seed.versionName,
      targetSdk: 36,
      themeColor: seed.themeColor,
      accentColor: seed.accentColor,
      permissions: seed.permissions,
      description: seed.description,
      runtimeHtml: seed.runtimeHtml,
    });

    const record: BuiltAppRecord = {
      id: seed.id,
      appName: seed.appName,
      packageName: seed.packageName,
      description: seed.description,
      sourceType: 'prompt',
      targetProfile: seed.targetProfile,
      themeColor: seed.themeColor,
      accentColor: seed.accentColor,
      permissions: seed.permissions,
      currentVersionCode: seed.versionCode,
      currentVersionName: seed.versionName,
      createdAt: now,
      updatedAt: now,
      keystoreFingerprint: built.keyMaterial.sha256Fingerprint,
      keystoreAlias: built.keyMaterial.alias,
      hasKeystore: true,
      latestVerification: built.verification,
      latestAutoFixes: built.autoFixes,
      history: [
        {
          versionCode: seed.versionCode,
          versionName: seed.versionName,
          builtAt: now,
          summary: 'Verified production build (Android 16 API 36 + Samsung One UI)',
          signingMode: 'signed',
          signedApkSize: built.signedApk.length,
          unsignedApkSize: built.unsignedApk.length,
          sha256Apk: built.sha256SignedApk,
          verification: built.verification,
          autoFixes: built.autoFixes,
        },
      ],
      sourceFiles,
      runtimeHtml: seed.runtimeHtml,
      promptHistory: [seed.prompt],
    };

    saveBuiltAppArtifacts(record, built.signedApk, built.unsignedApk, built.keyMaterial);
  }
}
