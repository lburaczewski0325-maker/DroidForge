import type { SynthesizedAndroidApp } from './geminiBuilder';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizePackageName(raw: string | undefined, appName: string): string {
  if (raw) {
    const cleaned = raw
      .toLowerCase()
      .replace(/[^a-z0-9.]/g, '')
      .replace(/\.{2,}/g, '.')
      .replace(/^\.|\.$/g, '');
    if (/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(cleaned)) {
      return cleaned;
    }
  }
  const slug = appName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || 'nativeapp';
  return `com.droidforge.${slug}`;
}

function extractAppName(prompt: string, fallback?: string): string {
  if (fallback?.trim()) return fallback.trim().slice(0, 48);

  const lower = prompt.toLowerCase();
  if (lower.includes('timer') || lower.includes('stopwatch')) return 'Pulse Chrono Pro';
  if (lower.includes('calc') || lower.includes('converter')) return 'QuickMath Matrix';
  if (lower.includes('inventory') || lower.includes('stock')) return 'StockMaster Vault';
  if (lower.includes('note') || lower.includes('memo') || lower.includes('journal')) return 'OmniNote Vault';
  if (lower.includes('inspect') || lower.includes('audit')) return 'FieldAudit Inspector';
  if (lower.includes('sensor') || lower.includes('telemetry') || lower.includes('battery')) return 'SenseGrid Telemetry';
  if (lower.includes('habit') || lower.includes('fitness') || lower.includes('workout')) return 'ApexPulse Coach';
  if (lower.includes('task') || lower.includes('todo')) return 'TaskFlow Prime';

  // Extract first 2-3 significant words from prompt
  const words = prompt
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !['build', 'app', 'that', 'with', 'create', 'make', 'native', 'for'].includes(w.toLowerCase()));

  if (words.length >= 2) {
    return `${words[0].charAt(0).toUpperCase() + words[0].slice(1)} ${words[1].charAt(0).toUpperCase() + words[1].slice(1)}`;
  }
  return 'DroidForge Native App';
}

export function synthesizeFallbackApp(params: {
  prompt: string;
  appName?: string;
  packageName?: string;
  targetSdk: number;
  existingApp?: {
    appName: string;
    packageName: string;
    description: string;
    runtimeHtml: string;
    promptHistory: string[];
  };
}): SynthesizedAndroidApp {
  const promptLower = params.prompt.toLowerCase();
  const appName = params.existingApp?.appName || extractAppName(params.prompt, params.appName);
  const packageName = params.existingApp?.packageName || sanitizePackageName(params.packageName, appName);

  let themeColor = '#0F172A';
  let accentColor = '#2563EB';
  const permissions: string[] = [];

  const isTimer = promptLower.includes('timer') || promptLower.includes('stopwatch') || promptLower.includes('clock');
  const isCalc = promptLower.includes('calc') || promptLower.includes('calculator') || promptLower.includes('budget') || promptLower.includes('finance') || promptLower.includes('expense');
  const isTask = promptLower.includes('task') || promptLower.includes('todo') || promptLower.includes('checklist') || promptLower.includes('inspect');
  const isSensor = promptLower.includes('sensor') || promptLower.includes('vibrat') || promptLower.includes('telemetry') || promptLower.includes('hardware');

  if (isTimer) {
    accentColor = '#16A34A';
    permissions.push('android.permission.VIBRATE');
  } else if (isCalc) {
    accentColor = '#0D9488';
  } else if (isSensor) {
    accentColor = '#E11D48';
    permissions.push('android.permission.VIBRATE');
  }

  const description = params.existingApp
    ? `${appName} updated with: ${params.prompt.slice(0, 100)}`
    : `Native Android application engineered for ${appName}. Built with zero external dependencies, responsive Material 3 layout, and local persistence.`;

  let runtimeHtml: string;

  if (isTimer) {
    runtimeHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>${escapeHtml(appName)}</title>
<style>
  :root { --bg:#0f172a; --card:#1e293b; --ink:#f8fafc; --muted:#94a3b8; --accent:${accentColor}; }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { font-family:system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--ink); min-height:100vh; display:flex; flex-direction:column; }
  header { padding:18px 20px; border-bottom:1px solid #334155; display:flex; justify-content:space-between; align-items:center; }
  main { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:24px; text-align:center; }
  .digits { font-size:64px; font-weight:700; font-family:monospace; font-variant-numeric:tabular-nums; margin:24px 0; color:#fff; }
  .controls { display:flex; gap:12px; width:100%; max-width:340px; }
  button { flex:1; min-height:48px; border-radius:12px; border:none; font-size:15px; font-weight:600; cursor:pointer; }
  .btn-run { background:${accentColor}; color:#fff; }
  .btn-alt { background:#334155; color:#f8fafc; }
  .laps { margin-top:24px; width:100%; max-width:340px; text-align:left; max-height:180px; overflow-y:auto; font-family:monospace; font-size:13px; }
  .lap-row { display:flex; justify-content:space-between; padding:8px 0; border-bottom:1px solid #334155; }
</style>
</head>
<body>
  <header>
    <div>
      <div style="font-weight:700;font-size:16px;">${escapeHtml(appName)}</div>
      <div style="font-size:11px;color:var(--muted);">${escapeHtml(packageName)}</div>
    </div>
    <span style="font-size:11px;padding:4px 8px;background:#334155;border-radius:6px;">API ${params.targetSdk}</span>
  </header>
  <main>
    <div style="font-size:13px;color:var(--muted);letter-spacing:1px;text-transform:uppercase;">Precision Stopwatch & Timer</div>
    <div id="digits" class="digits">00:00.0</div>
    <div class="controls">
      <button id="toggleBtn" class="btn-run">Start</button>
      <button id="lapBtn" class="btn-alt">Lap</button>
      <button id="resetBtn" class="btn-alt">Reset</button>
    </div>
    <div id="laps" class="laps"></div>
  </main>
  <script>
    let t0 = 0, elapsed = 0, timer = null, laps = [];
    const dig = document.getElementById('digits');
    const tog = document.getElementById('toggleBtn');
    const lapsEl = document.getElementById('laps');
    function fmt(ms) {
      const m = Math.floor(ms / 60000);
      const s = Math.floor((ms % 60000) / 1000);
      const d = Math.floor((ms % 1000) / 100);
      return String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0') + '.' + d;
    }
    tog.addEventListener('click', () => {
      if (timer) {
        clearInterval(timer); timer = null; tog.textContent = 'Resume';
      } else {
        t0 = performance.now() - elapsed;
        timer = setInterval(() => { elapsed = performance.now() - t0; dig.textContent = fmt(elapsed); }, 80);
        tog.textContent = 'Pause';
      }
    });
    document.getElementById('lapBtn').addEventListener('click', () => {
      if (elapsed <= 0) return;
      laps.unshift(fmt(elapsed));
      lapsEl.innerHTML = laps.map((l, i) => '<div class="lap-row"><span>Lap ' + (laps.length - i) + '</span><span>' + l + '</span></div>').join('');
    });
    document.getElementById('resetBtn').addEventListener('click', () => {
      if (timer) { clearInterval(timer); timer = null; }
      elapsed = 0; dig.textContent = '00:00.0'; tog.textContent = 'Start';
      laps = []; lapsEl.innerHTML = '';
    });
  </script>
</body>
</html>`;
  } else if (isCalc) {
    runtimeHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>${escapeHtml(appName)}</title>
<style>
  :root { --bg:#f8fafc; --card:#ffffff; --ink:#0f172a; --muted:#64748b; --accent:${accentColor}; --border:#e2e8f0; }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { font-family:system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--ink); padding-bottom:24px; }
  header { background:#0f172a; color:#fff; padding:18px 20px; display:flex; justify-content:space-between; align-items:center; }
  main { max-width:540px; margin:0 auto; padding:16px; }
  .card { background:var(--card); border:1px solid var(--border); border-radius:14px; padding:16px; margin-bottom:14px; }
  .display { font-size:32px; font-weight:700; font-family:monospace; text-align:right; padding:12px; background:#f1f5f9; border-radius:10px; margin-bottom:12px; min-height:60px; word-break:break-all; }
  .grid { display:grid; grid-template-columns:repeat(4,1fr); gap:8px; }
  button { min-height:48px; border-radius:10px; border:1px solid var(--border); background:#fff; font-size:18px; font-weight:600; cursor:pointer; }
  button.op { background:#f1f5f9; color:${accentColor}; }
  button.eq { background:${accentColor}; color:#fff; border-color:${accentColor}; }
  .history-item { font-size:12px; padding:6px 0; border-bottom:1px solid var(--border); font-family:monospace; color:var(--muted); }
</style>
</head>
<body>
  <header>
    <div>
      <div style="font-weight:700;font-size:16px;">${escapeHtml(appName)}</div>
      <div style="font-size:11px;color:#94a3b8;">${escapeHtml(packageName)}</div>
    </div>
    <span style="font-size:11px;padding:4px 8px;background:#1e293b;border-radius:6px;">API ${params.targetSdk}</span>
  </header>
  <main>
    <div class="card">
      <div id="disp" class="display">0</div>
      <div class="grid">
        <button class="op" onclick="c()">C</button>
        <button class="op" onclick="del()">⌫</button>
        <button class="op" onclick="app('%')">%</button>
        <button class="op" onclick="app('/')">÷</button>
        <button onclick="app('7')">7</button>
        <button onclick="app('8')">8</button>
        <button onclick="app('9')">9</button>
        <button class="op" onclick="app('*')">×</button>
        <button onclick="app('4')">4</button>
        <button onclick="app('5')">5</button>
        <button onclick="app('6')">6</button>
        <button class="op" onclick="app('-')">-</button>
        <button onclick="app('1')">1</button>
        <button onclick="app('2')">2</button>
        <button onclick="app('3')">3</button>
        <button class="op" onclick="app('+')">+</button>
        <button onclick="app('0')">0</button>
        <button onclick="app('.')">.</button>
        <button onclick="app('00')">00</button>
        <button class="eq" onclick="eq()">=</button>
      </div>
    </div>
    <div class="card">
      <div style="font-weight:600;font-size:13px;margin-bottom:8px;">Calculation Journal</div>
      <div id="hist"></div>
    </div>
  </main>
  <script>
    let expr = '';
    const d = document.getElementById('disp');
    const h = document.getElementById('hist');
    function app(val) { if(expr==='0') expr=''; expr += val; d.textContent = expr; }
    function c() { expr = '0'; d.textContent = '0'; }
    function del() { expr = expr.slice(0,-1) || '0'; d.textContent = expr; }
    function eq() {
      try {
        const clean = expr.replace(/[^0-9+\\-*\\/.]/g,'');
        const res = Function('"use strict";return (' + clean + ')')();
        h.innerHTML = '<div class="history-item">' + expr + ' = <strong>' + res + '</strong></div>' + h.innerHTML;
        expr = String(res);
        d.textContent = expr;
      } catch(e) { d.textContent = 'Error'; expr = ''; }
    }
  </script>
</body>
</html>`;
  } else {
    runtimeHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>${escapeHtml(appName)}</title>
<style>
  :root { --bg:#f8fafc; --card:#ffffff; --ink:#0f172a; --muted:#64748b; --accent:${accentColor}; --border:#e2e8f0; }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { font-family:system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--ink); padding-bottom:30px; }
  header { background:#0f172a; color:#fff; padding:18px 20px; display:flex; justify-content:space-between; align-items:center; }
  main { max-width:540px; margin:0 auto; padding:16px; }
  .card { background:var(--card); border:1px solid var(--border); border-radius:14px; padding:16px; margin-bottom:14px; }
  .kpi-row { display:flex; gap:12px; margin-bottom:14px; }
  .kpi-card { flex:1; background:var(--card); border:1px solid var(--border); border-radius:12px; padding:12px; text-align:center; }
  .kpi-val { font-size:24px; font-weight:700; color:${accentColor}; font-variant-numeric:tabular-nums; }
  input, textarea, select { width:100%; min-height:44px; padding:10px 12px; border:1px solid var(--border); border-radius:10px; font-size:14px; margin-bottom:10px; }
  button.submit { width:100%; min-height:44px; background:${accentColor}; color:#fff; border:none; border-radius:10px; font-weight:600; font-size:15px; cursor:pointer; }
  .item { display:flex; justify-content:space-between; align-items:center; padding:10px 0; border-bottom:1px solid var(--border); }
  .item:last-child { border-bottom:none; }
  .tag { font-size:10px; padding:2px 8px; border-radius:6px; background:#f1f5f9; color:var(--muted); font-weight:600; }
  .btn-del { background:transparent; border:none; color:#ef4444; font-size:18px; cursor:pointer; padding:4px 8px; }
</style>
</head>
<body>
  <header>
    <div>
      <div style="font-weight:700;font-size:16px;">${escapeHtml(appName)}</div>
      <div style="font-size:11px;color:#94a3b8;">${escapeHtml(packageName)}</div>
    </div>
    <span style="font-size:11px;padding:4px 8px;background:#1e293b;border-radius:6px;">Android 16 Ready</span>
  </header>
  <main>
    <div class="kpi-row">
      <div class="kpi-card">
        <div style="font-size:11px;color:var(--muted);">Total Entries</div>
        <div id="count" class="kpi-val">0</div>
      </div>
      <div class="kpi-card">
        <div style="font-size:11px;color:var(--muted);">Active Items</div>
        <div id="activeCount" class="kpi-val">0</div>
      </div>
    </div>

    <form id="entryForm" class="card">
      <div style="font-weight:600;font-size:13px;margin-bottom:10px;">Create New Entry</div>
      <input id="title" placeholder="Item or task title" required />
      <select id="priority">
        <option value="Normal">Priority: Normal</option>
        <option value="High">Priority: High</option>
        <option value="Critical">Priority: Critical</option>
      </select>
      <button type="submit" class="submit">Save Entry</button>
    </form>

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <span style="font-weight:600;font-size:13px;">Stored Records</span>
        <span style="font-size:11px;color:var(--muted);">Offline LocalStorage</span>
      </div>
      <div id="itemsList"></div>
    </div>
  </main>
  <script>
    const STORAGE_KEY = '${escapeHtml(appName.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase())}_items_v1';
    function load() {
      try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); }
      catch(e) { return []; }
    }
    let items = load();
    if (items.length === 0) {
      items = [
        { id: 1, title: 'Initial setup inspection verified', pri: 'Normal' },
        { id: 2, title: 'Security policy compliance check passed', pri: 'High' }
      ];
    }
    function render() {
      document.getElementById('count').textContent = items.length;
      document.getElementById('activeCount').textContent = items.length;
      const list = document.getElementById('itemsList');
      if (items.length === 0) {
        list.innerHTML = '<div style="padding:16px 0;text-align:center;color:#94a3b8;font-size:13px;">No items logged yet.</div>';
        return;
      }
      list.innerHTML = items.map((it, idx) =>
        '<div class="item"><div><div style="font-size:14px;font-weight:500;">' +
        it.title.replace(/</g,'&lt;') +
        '</div><span class="tag">' + it.pri + '</span></div>' +
        '<button class="btn-del" onclick="delItem(' + idx + ')">×</button></div>'
      ).join('');
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); } catch(e) {}
    }
    window.delItem = function(idx) { items.splice(idx, 1); render(); };
    document.getElementById('entryForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const title = document.getElementById('title').value.trim();
      const pri = document.getElementById('priority').value;
      if (!title) return;
      items.unshift({ id: Date.now(), title, pri });
      document.getElementById('title').value = '';
      render();
    });
    render();
  </script>
</body>
</html>`;
  }

  const pkgPath = packageName.replace(/\./g, '/');

  const kotlinActivityCode = `package ${packageName}

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.webkit.WebSettings
import android.webkit.WebView

class MainActivity : Activity() {
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val webView = WebView(this)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        webView.loadUrl("file:///android_asset/app.html")
        setContentView(webView)
    }
}
`;

  const kotlinScreenCode = `package ${packageName}.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun AppScaffold() {
    MaterialTheme {
        Surface(modifier = Modifier.fillMaxSize()) {
            Column(modifier = Modifier.padding(20.dp)) {
                Text("${appName}", style = MaterialTheme.typography.headlineMedium)
                Spacer(Modifier.height(8.dp))
                Text("${description}", style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}
`;

  return {
    appName,
    packageName,
    description,
    themeColor,
    accentColor,
    permissions,
    kotlinActivityCode,
    kotlinScreenCode,
    runtimeHtml,
    changeSummary: params.existingApp ? `Updated with: ${params.prompt}` : 'Initial verified release',
  };
}
