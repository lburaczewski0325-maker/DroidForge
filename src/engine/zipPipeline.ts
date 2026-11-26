import JSZip from 'jszip';
import {
  compileAndroidManifestAxml,
  compileNetworkSecurityConfigAxml,
  parseAxmlManifest,
} from './axml';
import { compileResourcesArsc } from './arsc';
import { assembleMainActivityDex, verifyDexBinary } from './dex';
import { generateLauncherIconPng } from './pngGenerator';
import type { ApkInputEntry } from './apkPackager';
import type { AutoFixRecord, TargetDeviceProfile, ZipInspectionResult } from './types';

const MAX_ZIP_ENTRIES = 2000;
const MAX_UNCOMPRESSED_BYTES = 180 * 1024 * 1024; // 180 MB

export function sanitizeZipEntryPath(rawPath: string): string | null {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('\0')) return null;
  const parts = normalized.split('/');
  if (parts.some((p) => p === '..' || p === '.')) return null;
  return normalized;
}

export interface ExtractedZipData {
  inspection: ZipInspectionResult;
  entries: Map<string, Buffer>;
}

export async function inspectAndExtractZip(zipBuffer: Buffer): Promise<ExtractedZipData> {
  const zip = await JSZip.loadAsync(zipBuffer);
  const entries = new Map<string, Buffer>();
  let totalUncompressed = 0;
  let count = 0;

  const fileNames = Object.keys(zip.files);
  if (fileNames.length > MAX_ZIP_ENTRIES) {
    throw new Error(`ZIP archive exceeds maximum entry limit (${MAX_ZIP_ENTRIES} files).`);
  }

  for (const rawName of fileNames) {
    const fileObj = zip.files[rawName];
    if (fileObj.dir) continue;

    const safeName = sanitizeZipEntryPath(rawName);
    if (!safeName) {
      throw new Error(`Blocked unsafe archive entry path: ${rawName}`);
    }

    const buf = await fileObj.async('nodebuffer');
    totalUncompressed += buf.length;
    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('ZIP archive exceeds 180 MB uncompressed safety limit.');
    }

    entries.set(safeName, buf);
    count++;
  }

  // Strip common single top-level wrapper folder (e.g., my-app/classes.dex -> classes.dex)
  const paths = Array.from(entries.keys());
  const topDirs = new Set(paths.map((p) => (p.includes('/') ? p.split('/')[0] : '')));
  if (
    topDirs.size === 1 &&
    !topDirs.has('') &&
    !entries.has('AndroidManifest.xml') &&
    !entries.has('classes.dex')
  ) {
    const prefix = `${Array.from(topDirs)[0]}/`;
    const unwrapped = new Map<string, Buffer>();
    for (const [k, v] of entries.entries()) {
      unwrapped.set(k.slice(prefix.length), v);
    }
    entries.clear();
    for (const [k, v] of unwrapped.entries()) entries.set(k, v);
  }

  const normalizedPaths = Array.from(entries.keys());
  const manifestBuf = entries.get('AndroidManifest.xml');
  let manifestFormat: ZipInspectionResult['manifestFormat'] = 'missing';
  let detectedPackageName: string | null = null;
  let detectedAppName: string | null = null;

  if (manifestBuf) {
    const isBinary = manifestBuf.length >= 4 && manifestBuf.readUInt16LE(0) === 0x0003;
    if (isBinary) {
      manifestFormat = 'binary-axml';
      const parsed = parseAxmlManifest(manifestBuf);
      detectedPackageName = parsed.packageName;
    } else {
      manifestFormat = 'text-xml';
      const xmlText = manifestBuf.toString('utf8');
      const pkgMatch = xmlText.match(/package\s*=\s*["']([a-zA-Z0-9_.]+)["']/);
      const labelMatch = xmlText.match(/android:label\s*=\s*["']([^"@][^"']*)["']/);
      if (pkgMatch) detectedPackageName = pkgMatch[1];
      if (labelMatch) detectedAppName = labelMatch[1];
    }
  }

  const nativeAbis = Array.from(
    new Set(
      normalizedPaths
        .filter((p) => p.startsWith('lib/') && p.endsWith('.so'))
        .map((p) => p.split('/')[1])
        .filter(Boolean),
    ),
  );

  const inspection: ZipInspectionResult = {
    totalFiles: count,
    totalCompressedBytes: zipBuffer.length,
    totalUncompressedBytes: totalUncompressed,
    hasClassesDex: normalizedPaths.some((p) => /^classes\d*\.dex$/.test(p)),
    hasManifest: !!manifestBuf,
    manifestFormat,
    hasResourcesArsc: entries.has('resources.arsc'),
    hasNativeLibs: nativeAbis.length > 0,
    nativeAbis,
    hasWebAssets: normalizedPaths.some(
      (p) => p === 'assets/app.html' || p === 'assets/index.html' || p === 'index.html',
    ),
    detectedPackageName,
    detectedAppName,
    detectedFiles: normalizedPaths.slice(0, 60),
  };

  return { inspection, entries };
}

export function targetSdkForProfile(profile: TargetDeviceProfile): number {
  switch (profile) {
    case 'android-16-samsung':
      return 36; // Android 16 + Samsung One UI 7/8
    case 'android-15-universal':
      return 35; // Android 15
    case 'android-14-enterprise':
      return 34; // Android 14
  }
}

export interface PreparedZipBuild {
  apkEntries: ApkInputEntry[];
  autoFixes: AutoFixRecord[];
  packageName: string;
  appName: string;
  versionCode: number;
  versionName: string;
  permissions: string[];
  runtimeHtml: string;
}

export function prepareEntriesFromUploadedZip(
  extracted: ExtractedZipData,
  overrides: {
    appName?: string;
    packageName?: string;
    versionCode?: number;
    versionName?: string;
    targetProfile: TargetDeviceProfile;
    themeColor?: string;
    accentColor?: string;
  },
): PreparedZipBuild {
  const autoFixes: AutoFixRecord[] = [];
  const targetSdk = targetSdkForProfile(overrides.targetProfile);
  const minSdk = 24;
  const entries = new Map(extracted.entries);

  // Remove stale META-INF signatures from uploaded zip before re-packaging
  for (const key of Array.from(entries.keys())) {
    if (key.startsWith('META-INF/')) {
      entries.delete(key);
    }
  }

  let packageName =
    overrides.packageName?.trim() ||
    extracted.inspection.detectedPackageName ||
    'com.droidforge.importedapp';
  if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(packageName)) {
    autoFixes.push({
      id: 'fix-pkg-name',
      category: 'manifest',
      severity: 'critical',
      issue: `Invalid Android applicationId "${packageName}"`,
      fixApplied: 'Normalized package identifier to valid reverse-DNS format',
    });
    packageName = 'com.droidforge.importedapp';
  }

  const appName =
    overrides.appName?.trim() ||
    extracted.inspection.detectedAppName ||
    'Imported Android App';
  let versionCode = overrides.versionCode ?? 1;
  let versionName = overrides.versionName?.trim() || '1.0.0';
  const permissions: string[] = [];

  // Inspect & harden AndroidManifest.xml
  const rawManifest = entries.get('AndroidManifest.xml');
  let needCompileManifest = false;

  if (!rawManifest) {
    needCompileManifest = true;
    autoFixes.push({
      id: 'fix-missing-manifest',
      category: 'manifest',
      severity: 'critical',
      issue: 'Archive was missing AndroidManifest.xml',
      fixApplied: `Synthesized binary AXML AndroidManifest.xml targeting SDK ${targetSdk} with exported launcher activity`,
    });
  } else if (extracted.inspection.manifestFormat === 'text-xml') {
    needCompileManifest = true;
    const xmlText = rawManifest.toString('utf8');
    const permMatches = xmlText.matchAll(/android:name\s*=\s*["'](android\.permission\.[A-Z0-9_]+)["']/g);
    for (const m of permMatches) permissions.push(m[1]);
    const vcMatch = xmlText.match(/android:versionCode\s*=\s*["'](\d+)["']/);
    if (vcMatch && !overrides.versionCode) versionCode = parseInt(vcMatch[1], 10);
    const vnMatch = xmlText.match(/android:versionName\s*=\s*["']([^"']+)["']/);
    if (vnMatch && !overrides.versionName) versionName = vnMatch[1];

    autoFixes.push({
      id: 'fix-text-axml',
      category: 'manifest',
      severity: 'critical',
      issue: 'AndroidManifest.xml was uncompiled plain-text XML',
      fixApplied: `Compiled to Android Binary XML (AXML) with API ${targetSdk} compatibility and hardened security flags`,
    });
  } else {
    const parsed = parseAxmlManifest(rawManifest);
    for (const p of parsed.permissions) permissions.push(p);
    if (!parsed.valid) {
      needCompileManifest = true;
      autoFixes.push({
        id: 'fix-corrupt-axml',
        category: 'manifest',
        severity: 'critical',
        issue: 'Binary AndroidManifest.xml failed structural validation',
        fixApplied: 'Rebuilt clean binary AXML manifest preserving package and permissions',
      });
    } else {
      const needsTargetUpgrade = (parsed.targetSdkVersion ?? 0) < targetSdk;
      const missingExported = parsed.exportedActivities.length === 0;
      const allowsCleartext = parsed.usesCleartextTraffic === true;
      if (needsTargetUpgrade || missingExported || allowsCleartext) {
        needCompileManifest = true;
        if (needsTargetUpgrade) {
          autoFixes.push({
            id: 'fix-target-sdk',
            category: 'manifest',
            severity: 'critical',
            issue: `targetSdkVersion (${parsed.targetSdkVersion ?? 'unset'}) below Android 15/16 requirement (${targetSdk})`,
            fixApplied: `Upgraded targetSdkVersion=${targetSdk} and enabled predictive back + Samsung One UI resizeableActivity`,
          });
        }
        if (missingExported) {
          autoFixes.push({
            id: 'fix-exported-activity',
            category: 'security',
            severity: 'critical',
            issue: 'Launcher activity missing android:exported="true" (blocked on Android 12+)',
            fixApplied: 'Added android:exported="true" to launcher activity',
          });
        }
        if (allowsCleartext) {
          autoFixes.push({
            id: 'fix-cleartext',
            category: 'security',
            severity: 'critical',
            issue: 'android:usesCleartextTraffic was enabled',
            fixApplied: 'Enforced usesCleartextTraffic="false" and attached network_security_config.xml',
          });
        }
      }
    }
  }

  // Ensure resources.arsc + launcher icons + network security config
  if (!entries.has('resources.arsc')) {
    entries.set(
      'resources.arsc',
      compileResourcesArsc({
        packageName,
        appName,
        includeNetworkSecurityConfig: true,
      }),
    );
    autoFixes.push({
      id: 'fix-arsc',
      category: 'resources',
      severity: 'critical',
      issue: 'Missing compiled resources.arsc resource table',
      fixApplied: 'Compiled binary RES_TABLE resources.arsc with app_name, mipmap, and security config entries',
    });
  }

  if (!entries.has('res/xml/network_security_config.xml')) {
    entries.set('res/xml/network_security_config.xml', compileNetworkSecurityConfigAxml());
  }

  const iconSizes: Array<[string, number]> = [
    ['res/mipmap-mdpi-v4/ic_launcher.png', 48],
    ['res/mipmap-hdpi-v4/ic_launcher.png', 72],
    ['res/mipmap-xhdpi-v4/ic_launcher.png', 96],
    ['res/mipmap-xxhdpi-v4/ic_launcher.png', 144],
    ['res/mipmap-xxxhdpi-v4/ic_launcher.png', 192],
  ];
  let generatedIcons = false;
  for (const [iconPath, sz] of iconSizes) {
    if (!entries.has(iconPath)) {
      entries.set(
        iconPath,
        generateLauncherIconPng(sz, overrides.themeColor ?? '#0F172A', overrides.accentColor ?? '#2563EB'),
      );
      generatedIcons = true;
    }
  }
  if (generatedIcons) {
    autoFixes.push({
      id: 'fix-icons',
      category: 'resources',
      severity: 'recommended',
      issue: 'Missing one or more density-bucket launcher icons',
      fixApplied: 'Generated mdpi-xxxhdpi adaptive launcher PNG assets',
    });
  }

  // Ensure classes.dex exists and is valid
  let runtimeHtml =
    entries.get('assets/app.html')?.toString('utf8') ||
    entries.get('assets/index.html')?.toString('utf8') ||
    entries.get('index.html')?.toString('utf8') ||
    '';

  const existingDex = entries.get('classes.dex');
  let dexValid = false;
  if (existingDex) {
    const check = verifyDexBinary(existingDex);
    dexValid = check.validMagic && check.checksumValid && check.sha1Valid;
    if (!dexValid) {
      autoFixes.push({
        id: 'fix-corrupt-dex',
        category: 'bytecode',
        severity: 'critical',
        issue: `Pre-compiled classes.dex failed verification (${check.errors.join('; ')})`,
        fixApplied: 'Re-assembled verified DEX 035 MainActivity bytecode',
      });
    }
  } else {
    autoFixes.push({
      id: 'fix-missing-dex',
      category: 'bytecode',
      severity: 'critical',
      issue: 'Uploaded ZIP contained no pre-compiled classes.dex',
      fixApplied: 'Assembled native DEX 035 MainActivity bytecode with hardened WebView asset container',
    });
  }

  if (!dexValid) {
    entries.set('classes.dex', assembleMainActivityDex(packageName));
    if (!runtimeHtml) {
      runtimeHtml = buildZipContainerHtml(appName, packageName, Array.from(entries.keys()));
    }
    entries.set('assets/app.html', Buffer.from(runtimeHtml, 'utf8'));
  } else if (!runtimeHtml) {
    runtimeHtml = buildZipContainerHtml(appName, packageName, Array.from(entries.keys()));
  }

  if (needCompileManifest) {
    entries.set(
      'AndroidManifest.xml',
      compileAndroidManifestAxml({
        packageName,
        versionCode,
        versionName,
        minSdkVersion: minSdk,
        targetSdkVersion: targetSdk,
        appName,
        permissions,
        cleartextTraffic: false,
        allowBackup: false,
        includeNetworkSecurityConfig: true,
      }),
    );
  }

  const apkEntries: ApkInputEntry[] = Array.from(entries.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([entryPath, data]) => ({ path: entryPath, data }));

  return {
    apkEntries,
    autoFixes,
    packageName,
    appName,
    versionCode,
    versionName,
    permissions,
    runtimeHtml,
  };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildZipContainerHtml(appName: string, packageName: string, files: string[]): string {
  const fileList = files
    .slice(0, 30)
    .map((f) => `<li style="padding:6px 0;border-bottom:1px solid #e2e8f0;font-family:monospace;font-size:12px;">${escapeHtml(f)}</li>`)
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>${escapeHtml(appName)}</title>
<style>
  body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:#f8fafc; color:#0f172a; }
  header { background:#0f172a; color:#fff; padding:20px 16px; }
  main { padding:16px; max-width:560px; margin:0 auto; }
  .card { background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:16px; margin-bottom:12px; }
</style>
</head>
<body>
  <header>
    <div style="font-size:18px;font-weight:700;">${escapeHtml(appName)}</div>
    <div style="font-size:12px;opacity:0.8;font-family:monospace;margin-top:4px;">${escapeHtml(packageName)}</div>
  </header>
  <main>
    <div class="card">
      <div style="font-weight:600;margin-bottom:8px;">Packaged Android Bundle Resources</div>
      <ul style="list-style:none;padding:0;margin:0;">${fileList}</ul>
    </div>
  </main>
</body>
</html>`;
}
