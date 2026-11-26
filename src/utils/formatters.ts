import JSZip from 'jszip';
import type { TargetDeviceProfile } from '../engine/types';

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function formatProfileLabel(profile: TargetDeviceProfile): string {
  switch (profile) {
    case 'android-16-samsung':
      return 'Android 16 (API 36) · Samsung One UI';
    case 'android-15-universal':
      return 'Android 15 (API 35) · Universal';
    case 'android-14-enterprise':
      return 'Android 14 (API 34) · Enterprise LTS';
  }
}

export function isValidAndroidPackageName(pkg: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(pkg.trim());
}

export async function createSampleProjectZipBlob(): Promise<Blob> {
  const zip = new JSZip();
  zip.file(
    'AndroidManifest.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.droidforge.fieldnotes"
    android:versionCode="1"
    android:versionName="1.0.0">
  <uses-permission android:name="android.permission.VIBRATE" />
  <application android:label="FieldNotes">
    <activity android:name=".MainActivity">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
    </activity>
  </application>
</manifest>
`,
  );
  zip.file(
    'assets/index.html',
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>FieldNotes</title>
<style>
  body { margin:0; font-family:system-ui,sans-serif; background:#f8fafc; color:#0f172a; padding:16px; }
  h1 { font-size:20px; margin:0 0 12px; }
  textarea { width:100%; min-height:110px; padding:12px; border:1px solid #cbd5e1; border-radius:10px; box-sizing:border-box; }
  button { margin-top:10px; width:100%; min-height:44px; background:#1d4ed8; color:#fff; border:none; border-radius:10px; font-weight:600; }
  li { padding:10px 0; border-bottom:1px solid #e2e8f0; list-style:none; }
</style>
</head>
<body>
  <h1>FieldNotes Offline</h1>
  <textarea id="noteInput" placeholder="Write a field observation..."></textarea>
  <button id="saveBtn" type="button">Save Note</button>
  <ul id="notes" style="padding:0;margin-top:16px;"></ul>
  <script>
    let list = [];
    try { list = JSON.parse(localStorage.getItem('fieldnotes_v1') || '[]'); } catch { list = []; }
    function render() {
      document.getElementById('notes').innerHTML = list.map(n => '<li>' + n.replace(/</g,'&lt;') + '</li>').join('');
      try { localStorage.setItem('fieldnotes_v1', JSON.stringify(list)); } catch {}
    }
    document.getElementById('saveBtn').addEventListener('click', () => {
      const val = document.getElementById('noteInput').value.trim();
      if (!val) return;
      list.unshift(val);
      document.getElementById('noteInput').value = '';
      render();
    });
    render();
  </script>
</body>
</html>`,
  );
  return zip.generateAsync({ type: 'blob' });
}
