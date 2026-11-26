import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import JSZip from 'jszip';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  buildNativeApkBundle,
  generateKotlinSourceFiles,
} from './src/engine/builderPipeline';
import type {
  BuildVersionRecord,
  BuiltAppRecord,
  SigningMode,
  StudioVersionInfo,
  TargetDeviceProfile,
} from './src/engine/types';
import {
  inspectAndExtractZip,
  prepareEntriesFromUploadedZip,
  targetSdkForProfile,
} from './src/engine/zipPipeline';
import {
  deleteBuiltApp,
  ensureSeededApps,
  getAppArtifactPath,
  getAppKeyMaterial,
  getBuiltApp,
  listBuiltApps,
  saveBuiltAppArtifacts,
} from './src/server/appStore';
import { synthesizeAndroidAppFromPrompt } from './src/server/geminiBuilder';

const PORT = 3000;
const STUDIO_APP_ID = 'studio-droidforge-companion';
const STUDIO_VERSION = '2.4.0';
const STUDIO_VERSION_CODE = 240;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB
    files: 1,
  },
});

function sanitizeDownloadFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64) || 'app';
}

function parseTargetProfile(raw: unknown): TargetDeviceProfile {
  if (raw === 'android-15-universal' || raw === 'android-14-enterprise') {
    return raw;
  }
  return 'android-16-samsung';
}

function parseSigningMode(raw: unknown): SigningMode {
  return raw === 'unsigned' ? 'unsigned' : 'signed';
}

function bumpVersionName(current: string, bump: 'patch' | 'minor' | 'major'): string {
  const parts = current.split('.').map((n) => parseInt(n, 10));
  const maj = Number.isFinite(parts[0]) ? parts[0] : 1;
  const min = Number.isFinite(parts[1]) ? parts[1] : 0;
  const pat = Number.isFinite(parts[2]) ? parts[2] : 0;
  if (bump === 'major') return `${maj + 1}.0.0`;
  if (bump === 'minor') return `${maj}.${min + 1}.0`;
  return `${maj}.${min}.${pat + 1}`;
}

function buildStudioCompanionHtml(appUrl: string): string {
  const safeUrl = appUrl.replace(/["'<>]/g, '');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>DroidForge Studio</title>
<style>
  * { box-sizing:border-box; }
  body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:#f8fafc; color:#0f172a; }
  header { background:#0f172a; color:#fff; padding:18px 16px; }
  main { padding:16px; max-width:540px; margin:0 auto; }
  .card { background:#fff; border:1px solid #e2e8f0; border-radius:14px; padding:16px; margin-bottom:14px; }
  a.btn { display:block; text-align:center; text-decoration:none; background:#1d4ed8; color:#fff; padding:14px; border-radius:10px; font-weight:600; }
</style>
</head>
<body>
  <header>
    <div style="font-size:18px;font-weight:700;">DroidForge Studio Mobile</div>
    <div style="font-size:12px;color:#94a3b8;margin-top:4px;">v${STUDIO_VERSION} · Android 16 & Samsung One UI</div>
  </header>
  <main>
    <div class="card">
      <div style="font-weight:600;margin-bottom:6px;">Studio Companion Ready</div>
      <div style="font-size:14px;color:#475569;line-height:1.5;margin-bottom:14px;">
        Connect to your live DroidForge Studio workspace to build, sign, and download APKs directly on your device.
      </div>
      ${safeUrl ? `<a class="btn" href="${safeUrl}">Open Studio Workspace</a>` : ''}
    </div>
  </main>
</body>
</html>`;
}

async function startServer() {
  ensureSeededApps();

  const app = express();
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, studioVersion: STUDIO_VERSION });
  });

  app.get('/api/apps', (_req: Request, res: Response) => {
    const apps = listBuiltApps().filter((a) => a.id !== STUDIO_APP_ID);
    res.json({ apps });
  });

  app.get('/api/apps/:id', (req: Request, res: Response) => {
    const record = getBuiltApp(String(req.params.id));
    if (!record) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    res.json({ app: record });
  });

  app.delete('/api/apps/:id', (req: Request, res: Response) => {
    try {
      const removed = deleteBuiltApp(String(req.params.id));
      if (!removed) {
        res.status(404).json({ error: 'Application not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Delete failed.' });
    }
  });

  app.post('/api/inspect/zip', upload.single('file'), async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please select a .zip archive to inspect.' });
        return;
      }
      const extracted = await inspectAndExtractZip(req.file.buffer);
      res.json({ inspection: extracted.inspection });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to inspect ZIP archive.',
      });
    }
  });

  app.post('/api/build/zip', upload.single('file'), async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a .zip archive containing your code or resources.' });
        return;
      }

      const targetProfile = parseTargetProfile(req.body?.targetProfile);
      const signingMode = parseSigningMode(req.body?.signingMode);
      const targetSdk = targetSdkForProfile(targetProfile);

      const extracted = await inspectAndExtractZip(req.file.buffer);
      const prepared = prepareEntriesFromUploadedZip(extracted, {
        appName: typeof req.body?.appName === 'string' ? req.body.appName : undefined,
        packageName: typeof req.body?.packageName === 'string' ? req.body.packageName : undefined,
        versionName: typeof req.body?.versionName === 'string' ? req.body.versionName : undefined,
        targetProfile,
      });

      const built = buildNativeApkBundle({
        appName: prepared.appName,
        packageName: prepared.packageName,
        versionCode: prepared.versionCode,
        versionName: prepared.versionName,
        targetProfile,
        themeColor: '#0F172A',
        accentColor: '#1D4ED8',
        permissions: prepared.permissions,
        runtimeHtml: prepared.runtimeHtml,
        existingEntries: prepared.apkEntries,
        autoFixes: prepared.autoFixes,
      });

      const now = new Date().toISOString();
      const id = `app-${crypto.randomBytes(5).toString('hex')}`;
      const description = `Packaged from ZIP archive (${extracted.inspection.totalFiles} files${
        extracted.inspection.hasNativeLibs
          ? `, ABIs: ${extracted.inspection.nativeAbis.join(', ')}`
          : ''
      }) with automated Android ${targetSdk} hardening.`;

      const sourceFiles = generateKotlinSourceFiles({
        appName: prepared.appName,
        packageName: prepared.packageName,
        versionCode: prepared.versionCode,
        versionName: prepared.versionName,
        targetSdk,
        themeColor: '#0F172A',
        accentColor: '#1D4ED8',
        permissions: prepared.permissions,
        description,
        runtimeHtml: prepared.runtimeHtml,
      });

      const versionEntry: BuildVersionRecord = {
        versionCode: prepared.versionCode,
        versionName: prepared.versionName,
        builtAt: now,
        summary: `Initial ZIP-to-APK build (${prepared.autoFixes.length} auto-fixes applied)`,
        signingMode,
        signedApkSize: built.signedApk.length,
        unsignedApkSize: built.unsignedApk.length,
        sha256Apk: built.sha256SignedApk,
        verification: built.verification,
        autoFixes: built.autoFixes,
      };

      const record: BuiltAppRecord = {
        id,
        appName: prepared.appName,
        packageName: prepared.packageName,
        description,
        sourceType: 'zip',
        targetProfile,
        themeColor: '#0F172A',
        accentColor: '#1D4ED8',
        permissions: prepared.permissions,
        currentVersionCode: prepared.versionCode,
        currentVersionName: prepared.versionName,
        createdAt: now,
        updatedAt: now,
        keystoreFingerprint: built.keyMaterial.sha256Fingerprint,
        keystoreAlias: built.keyMaterial.alias,
        hasKeystore: true,
        latestVerification: built.verification,
        latestAutoFixes: built.autoFixes,
        history: [versionEntry],
        sourceFiles,
        runtimeHtml: prepared.runtimeHtml,
        promptHistory: [`Imported from ZIP archive (${req.file.originalname})`],
      };

      saveBuiltAppArtifacts(record, built.signedApk, built.unsignedApk, built.keyMaterial);
      res.status(201).json({ app: record, inspection: extracted.inspection });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'ZIP build failed.',
      });
    }
  });

  app.post('/api/build/prompt', async (req: Request, res: Response) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      if (prompt.length < 8) {
        res.status(400).json({ error: 'Describe the Android application you want to build (at least 8 characters).' });
        return;
      }

      const targetProfile = parseTargetProfile(req.body?.targetProfile);
      const signingMode = parseSigningMode(req.body?.signingMode);
      const targetSdk = targetSdkForProfile(targetProfile);

      const synthesized = await synthesizeAndroidAppFromPrompt({
        prompt,
        appName: typeof req.body?.appName === 'string' && req.body.appName.trim() ? req.body.appName.trim() : undefined,
        packageName: typeof req.body?.packageName === 'string' && req.body.packageName.trim() ? req.body.packageName.trim().toLowerCase() : undefined,
        targetSdk,
      });

      const built = buildNativeApkBundle({
        appName: synthesized.appName,
        packageName: synthesized.packageName,
        versionCode: 1,
        versionName: '1.0.0',
        targetProfile,
        themeColor: synthesized.themeColor,
        accentColor: synthesized.accentColor,
        permissions: synthesized.permissions,
        runtimeHtml: synthesized.runtimeHtml,
      });

      const sourceFiles = generateKotlinSourceFiles({
        appName: synthesized.appName,
        packageName: synthesized.packageName,
        versionCode: 1,
        versionName: '1.0.0',
        targetSdk,
        themeColor: synthesized.themeColor,
        accentColor: synthesized.accentColor,
        permissions: synthesized.permissions,
        description: synthesized.description,
        kotlinActivityCode: synthesized.kotlinActivityCode,
        kotlinScreenCode: synthesized.kotlinScreenCode,
        runtimeHtml: synthesized.runtimeHtml,
      });

      const now = new Date().toISOString();
      const id = `app-${crypto.randomBytes(5).toString('hex')}`;

      const versionEntry: BuildVersionRecord = {
        versionCode: 1,
        versionName: '1.0.0',
        builtAt: now,
        summary: synthesized.changeSummary || 'Initial native APK release',
        signingMode,
        signedApkSize: built.signedApk.length,
        unsignedApkSize: built.unsignedApk.length,
        sha256Apk: built.sha256SignedApk,
        verification: built.verification,
        autoFixes: built.autoFixes,
      };

      const record: BuiltAppRecord = {
        id,
        appName: synthesized.appName,
        packageName: synthesized.packageName,
        description: synthesized.description,
        sourceType: 'prompt',
        targetProfile,
        themeColor: synthesized.themeColor,
        accentColor: synthesized.accentColor,
        permissions: synthesized.permissions,
        currentVersionCode: 1,
        currentVersionName: '1.0.0',
        createdAt: now,
        updatedAt: now,
        keystoreFingerprint: built.keyMaterial.sha256Fingerprint,
        keystoreAlias: built.keyMaterial.alias,
        hasKeystore: true,
        latestVerification: built.verification,
        latestAutoFixes: built.autoFixes,
        history: [versionEntry],
        sourceFiles,
        runtimeHtml: synthesized.runtimeHtml,
        promptHistory: [prompt],
      };

      saveBuiltAppArtifacts(record, built.signedApk, built.unsignedApk, built.keyMaterial);
      res.status(201).json({ app: record });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Prompt-to-APK generation failed.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/apps/:id/update', upload.single('file'), async (req: Request, res: Response) => {
    try {
      const existing = getBuiltApp(String(req.params.id));
      if (!existing) {
        res.status(404).json({ error: 'Application not found.' });
        return;
      }

      const featurePrompt =
        typeof req.body?.featurePrompt === 'string' ? req.body.featurePrompt.trim() : '';
      if (!featurePrompt && !req.file) {
        res.status(400).json({ error: 'Provide feature update instructions or upload an updated ZIP archive.' });
        return;
      }

      const bumpType =
        req.body?.bumpType === 'major' || req.body?.bumpType === 'patch'
          ? req.body.bumpType
          : 'minor';
      const targetProfile = req.body?.targetProfile
        ? parseTargetProfile(req.body.targetProfile)
        : existing.targetProfile;
      const signingMode = parseSigningMode(req.body?.signingMode);
      const targetSdk = targetSdkForProfile(targetProfile);
      const nextVersionCode = existing.currentVersionCode + 1;
      const nextVersionName = bumpVersionName(existing.currentVersionName, bumpType);

      // Preserve original signing keystore so Android devices accept in-place APK upgrades!
      const preservedKey = getAppKeyMaterial(existing.id);

      let nextAppName = existing.appName;
      let nextDescription = existing.description;
      let nextPermissions = existing.permissions;
      let nextTheme = existing.themeColor;
      let nextAccent = existing.accentColor;
      let nextRuntimeHtml = existing.runtimeHtml;
      let kotlinActivityCode: string | undefined;
      let kotlinScreenCode: string | undefined;
      let changeSummary = featurePrompt || 'Updated bundle from ZIP archive';
      let existingEntries: import('./src/engine/apkPackager').ApkInputEntry[] | undefined;
      let autoFixes: import('./src/engine/types').AutoFixRecord[] = [];

      if (req.file) {
        const extracted = await inspectAndExtractZip(req.file.buffer);
        const prepared = prepareEntriesFromUploadedZip(extracted, {
          appName: existing.appName,
          packageName: existing.packageName,
          versionCode: nextVersionCode,
          versionName: nextVersionName,
          targetProfile,
          themeColor: existing.themeColor,
          accentColor: existing.accentColor,
        });
        existingEntries = prepared.apkEntries;
        autoFixes = prepared.autoFixes;
        nextPermissions = prepared.permissions;
        nextRuntimeHtml = prepared.runtimeHtml;
      } else {
        const synthesized = await synthesizeAndroidAppFromPrompt({
          prompt: featurePrompt,
          targetSdk,
          existingApp: {
            appName: existing.appName,
            packageName: existing.packageName,
            description: existing.description,
            runtimeHtml: existing.runtimeHtml,
            promptHistory: existing.promptHistory,
          },
        });
        nextAppName = synthesized.appName;
        nextDescription = synthesized.description;
        nextPermissions = synthesized.permissions;
        nextTheme = synthesized.themeColor;
        nextAccent = synthesized.accentColor;
        nextRuntimeHtml = synthesized.runtimeHtml;
        kotlinActivityCode = synthesized.kotlinActivityCode;
        kotlinScreenCode = synthesized.kotlinScreenCode;
        changeSummary = synthesized.changeSummary;
      }

      const built = buildNativeApkBundle({
        appName: nextAppName,
        packageName: existing.packageName,
        versionCode: nextVersionCode,
        versionName: nextVersionName,
        targetProfile,
        themeColor: nextTheme,
        accentColor: nextAccent,
        permissions: nextPermissions,
        runtimeHtml: nextRuntimeHtml,
        existingEntries,
        existingKeyMaterial: preservedKey,
        autoFixes,
      });

      const sourceFiles = generateKotlinSourceFiles({
        appName: nextAppName,
        packageName: existing.packageName,
        versionCode: nextVersionCode,
        versionName: nextVersionName,
        targetSdk,
        themeColor: nextTheme,
        accentColor: nextAccent,
        permissions: nextPermissions,
        description: nextDescription,
        kotlinActivityCode,
        kotlinScreenCode,
        runtimeHtml: nextRuntimeHtml,
      });

      const now = new Date().toISOString();
      const versionEntry: BuildVersionRecord = {
        versionCode: nextVersionCode,
        versionName: nextVersionName,
        builtAt: now,
        summary: changeSummary,
        signingMode,
        signedApkSize: built.signedApk.length,
        unsignedApkSize: built.unsignedApk.length,
        sha256Apk: built.sha256SignedApk,
        verification: built.verification,
        autoFixes: built.autoFixes,
      };

      const updated: BuiltAppRecord = {
        ...existing,
        appName: nextAppName,
        description: nextDescription,
        targetProfile,
        themeColor: nextTheme,
        accentColor: nextAccent,
        permissions: nextPermissions,
        currentVersionCode: nextVersionCode,
        currentVersionName: nextVersionName,
        updatedAt: now,
        keystoreFingerprint: built.keyMaterial.sha256Fingerprint,
        keystoreAlias: built.keyMaterial.alias,
        hasKeystore: true,
        latestVerification: built.verification,
        latestAutoFixes: built.autoFixes,
        history: [versionEntry, ...existing.history],
        sourceFiles,
        runtimeHtml: nextRuntimeHtml,
        promptHistory: [...existing.promptHistory, featurePrompt || `ZIP update v${nextVersionName}`],
      };

      saveBuiltAppArtifacts(updated, built.signedApk, built.unsignedApk, built.keyMaterial);
      res.json({ app: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'App update failed.';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/apps/:id/download/apk', (req: Request, res: Response) => {
    try {
      const record = getBuiltApp(String(req.params.id));
      if (!record) {
        res.status(404).json({ error: 'Application not found.' });
        return;
      }
      const mode = parseSigningMode(req.query.mode);
      const artifactPath = getAppArtifactPath(
        record.id,
        mode === 'unsigned' ? 'unsigned-apk' : 'signed-apk',
      );
      if (!artifactPath || !fs.existsSync(artifactPath)) {
        res.status(404).json({ error: 'APK artifact not found.' });
        return;
      }
      const stats = fs.statSync(artifactPath);
      const slug = sanitizeDownloadFilename(record.appName.toLowerCase().replace(/\s+/g, '-'));
      const suffix = mode === 'unsigned' ? 'unsigned' : 'signed';
      const filename = `${slug}-v${record.currentVersionName}-${suffix}.apk`;
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Length', String(stats.size));
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      fs.createReadStream(artifactPath).pipe(res);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Download failed.' });
    }
  });

  app.get('/api/apps/:id/download/keystore', (req: Request, res: Response) => {
    try {
      const record = getBuiltApp(String(req.params.id));
      if (!record) {
        res.status(404).json({ error: 'Application not found.' });
        return;
      }
      const ksPath = getAppArtifactPath(record.id, 'keystore-p12');
      if (!ksPath || !fs.existsSync(ksPath)) {
        res.status(404).json({ error: 'Keystore file not found.' });
        return;
      }
      const stats = fs.statSync(ksPath);
      const slug = sanitizeDownloadFilename(record.appName.toLowerCase().replace(/\s+/g, '-'));
      res.setHeader('Content-Type', 'application/x-pkcs12');
      res.setHeader('Content-Length', String(stats.size));
      res.setHeader('Content-Disposition', `attachment; filename="${slug}-release-keystore.p12"`);
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      fs.createReadStream(ksPath).pipe(res);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Keystore download failed.' });
    }
  });

  app.get('/api/apps/:id/download/keystore-info', (req: Request, res: Response) => {
    try {
      const record = getBuiltApp(String(req.params.id));
      if (!record) {
        res.status(404).json({ error: 'Application not found.' });
        return;
      }
      const ks = getAppKeyMaterial(record.id);
      if (!ks) {
        res.status(404).json({ error: 'Keystore metadata not found.' });
        return;
      }
      const slug = sanitizeDownloadFilename(record.appName.toLowerCase().replace(/\s+/g, '-'));
      const backupPayload = {
        appName: record.appName,
        packageName: record.packageName,
        keystoreFile: `${slug}-release-keystore.p12`,
        keystoreType: 'PKCS12',
        keyAlias: ks.alias,
        storePassword: ks.password,
        keyPassword: ks.password,
        sha256Fingerprint: ks.sha256Fingerprint,
        note: 'Keep this keystore backup safe. You need the same signing key to publish future updates to Android and Samsung Galaxy devices.',
      };
      const jsonBuf = Buffer.from(JSON.stringify(backupPayload, null, 2), 'utf8');
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Length', String(jsonBuf.length));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${slug}-keystore-backup-info.json"`,
      );
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.send(jsonBuf);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to export keystore info.' });
    }
  });

  app.get('/api/apps/:id/download/source', async (req: Request, res: Response) => {
    try {
      const record = getBuiltApp(String(req.params.id));
      if (!record) {
        res.status(404).json({ error: 'Application not found.' });
        return;
      }
      const zip = new JSZip();
      for (const file of record.sourceFiles) {
        zip.file(file.path, file.content);
      }
      const zipBuf = await zip.generateAsync({ type: 'nodebuffer' });
      const slug = sanitizeDownloadFilename(record.appName.toLowerCase().replace(/\s+/g, '-'));
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Length', String(zipBuf.length));
      res.setHeader('Content-Disposition', `attachment; filename="${slug}-android-source.zip"`);
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.send(zipBuf);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Source archive failed.' });
    }
  });

  app.get('/api/studio/version', (_req: Request, res: Response) => {
    const info: StudioVersionInfo = {
      currentVersion: STUDIO_VERSION,
      currentVersionCode: STUDIO_VERSION_CODE,
      latestVersion: STUDIO_VERSION,
      latestVersionCode: STUDIO_VERSION_CODE,
      updateAvailable: false,
      releaseChannel: 'Production (Android 16 / One UI 8 Ready)',
      targetAndroidSdk: 36,
      supportedDevices: [
        'Android 16 (API 36)',
        'Android 15 (API 35)',
        'Android 14 (API 34)',
        'Samsung Galaxy S24/S25/S26 & One UI',
        'Galaxy Z Fold / Flip & DeX',
      ],
      releaseNotes:
        'Includes APK Signature Scheme v2 + v3 RSA-2048 signing, 4-byte ZipAlign verification, and DEX 035 native bytecode assembly.',
      checkedAt: new Date().toISOString(),
    };
    res.json(info);
  });

  function ensureStudioCompanionApk(): BuiltAppRecord {
    const existing = getBuiltApp(STUDIO_APP_ID);
    if (existing && existing.currentVersionCode === STUDIO_VERSION_CODE) {
      return existing;
    }
    const appUrl = process.env.APP_URL || '';
    const html = buildStudioCompanionHtml(appUrl);
    const built = buildNativeApkBundle({
      appName: 'DroidForge Studio',
      packageName: 'com.droidforge.studio',
      versionCode: STUDIO_VERSION_CODE,
      versionName: STUDIO_VERSION,
      targetProfile: 'android-16-samsung',
      themeColor: '#0F172A',
      accentColor: '#1D4ED8',
      permissions: ['android.permission.INTERNET'],
      runtimeHtml: html,
      existingKeyMaterial: getAppKeyMaterial(STUDIO_APP_ID),
    });

    const now = new Date().toISOString();
    const record: BuiltAppRecord = {
      id: STUDIO_APP_ID,
      appName: 'DroidForge Studio',
      packageName: 'com.droidforge.studio',
      description: 'DroidForge Studio mobile companion APK for Android 16 and Samsung Galaxy devices.',
      sourceType: 'studio',
      targetProfile: 'android-16-samsung',
      themeColor: '#0F172A',
      accentColor: '#1D4ED8',
      permissions: ['android.permission.INTERNET'],
      currentVersionCode: STUDIO_VERSION_CODE,
      currentVersionName: STUDIO_VERSION,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      keystoreFingerprint: built.keyMaterial.sha256Fingerprint,
      keystoreAlias: built.keyMaterial.alias,
      hasKeystore: true,
      latestVerification: built.verification,
      latestAutoFixes: built.autoFixes,
      history: [],
      sourceFiles: [],
      runtimeHtml: html,
      promptHistory: [],
    };
    saveBuiltAppArtifacts(record, built.signedApk, built.unsignedApk, built.keyMaterial);
    return record;
  }

  app.get('/api/studio/download-apk', (req: Request, res: Response) => {
    const record = ensureStudioCompanionApk();
    const mode = parseSigningMode(req.query.mode);
    const artifactPath = getAppArtifactPath(
      record.id,
      mode === 'unsigned' ? 'unsigned-apk' : 'signed-apk',
    );
    if (!artifactPath || !fs.existsSync(artifactPath)) {
      res.status(500).json({ error: 'Unable to prepare Studio APK.' });
      return;
    }
    const stats = fs.statSync(artifactPath);
    const filename = `droidforge-studio-v${STUDIO_VERSION}-${mode}.apk`;
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Length', String(stats.size));
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    fs.createReadStream(artifactPath).pipe(res);
  });

  app.get('/api/studio/download-keystore', (_req: Request, res: Response) => {
    const record = ensureStudioCompanionApk();
    const ksPath = getAppArtifactPath(record.id, 'keystore-p12');
    if (!ksPath || !fs.existsSync(ksPath)) {
      res.status(500).json({ error: 'Keystore not found.' });
      return;
    }
    const stats = fs.statSync(ksPath);
    res.setHeader('Content-Type', 'application/x-pkcs12');
    res.setHeader('Content-Length', String(stats.size));
    res.setHeader('Content-Disposition', 'attachment; filename="droidforge-studio-keystore.p12"');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    fs.createReadStream(ksPath).pipe(res);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DroidForge Studio running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server boot error:', err);
  process.exit(1);
});
