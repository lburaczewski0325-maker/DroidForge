import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { compileAndroidManifestAxml, parseAxmlManifest } from './axml';
import { compileResourcesArsc, verifyResourcesArsc } from './arsc';
import { assembleMainActivityDex, verifyDexBinary } from './dex';
import { generateLauncherIconPng } from './pngGenerator';
import { generateSigningKeyMaterial, packageApk, verifyApkBinary } from './apkPackager';
import { inspectAndExtractZip, prepareEntriesFromUploadedZip, sanitizeZipEntryPath } from './zipPipeline';
import { buildNativeApkBundle } from './builderPipeline';

test('PNG launcher icon generator produces valid PNG signature and IHDR dimensions', () => {
  const png = generateLauncherIconPng(96, '#0F172A', '#2563EB');
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR');
  assert.equal(png.readUInt32BE(16), 96);
  assert.equal(png.readUInt32BE(20), 96);
});

test('AXML manifest compiler round-trips package, SDKs, permissions, and security flags', () => {
  const axml = compileAndroidManifestAxml({
    packageName: 'com.acme.vault',
    versionCode: 12,
    versionName: '2.4.0',
    minSdkVersion: 24,
    targetSdkVersion: 36,
    appName: 'Acme Vault',
    permissions: ['android.permission.VIBRATE'],
    cleartextTraffic: false,
    allowBackup: false,
  });

  const parsed = parseAxmlManifest(axml);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.packageName, 'com.acme.vault');
  assert.equal(parsed.versionCode, 12);
  assert.equal(parsed.versionName, '2.4.0');
  assert.equal(parsed.minSdkVersion, 24);
  assert.equal(parsed.targetSdkVersion, 36);
  assert.equal(parsed.usesCleartextTraffic, false);
  assert.deepEqual(parsed.exportedActivities, ['com.acme.vault.MainActivity']);
  assert.deepEqual(parsed.permissions, ['android.permission.VIBRATE']);
});

test('ARSC compiler produces valid RES_TABLE binary', () => {
  const arsc = compileResourcesArsc({ packageName: 'com.acme.vault', appName: 'Acme Vault' });
  const check = verifyResourcesArsc(arsc);
  assert.equal(check.valid, true);
  assert.equal(check.packageCount, 1);
});

test('DEX 035 assembler produces valid checksum, SHA-1, and class/method metadata', () => {
  const dex = assembleMainActivityDex('com.acme.vault');
  const check = verifyDexBinary(dex);
  assert.equal(check.validMagic, true);
  assert.equal(check.checksumValid, true);
  assert.equal(check.sha1Valid, true);
  assert.equal(check.classCount, 1);
  assert.equal(check.methodCount, 12);
  assert.deepEqual(check.errors, []);
});

test('APK packager produces zipaligned unsigned APK and cryptographically verified v1+v2+v3 signed APK', () => {
  const result = buildNativeApkBundle({
    appName: 'Vault Check',
    packageName: 'com.droidforge.vaultcheck',
    versionCode: 3,
    versionName: '1.2.0',
    targetProfile: 'android-16-samsung',
    themeColor: '#0F172A',
    accentColor: '#2563EB',
    permissions: ['android.permission.VIBRATE'],
    runtimeHtml: '<!doctype html><html><body><h1>Vault Check</h1></body></html>',
  });

  // Unsigned APK check
  const unsignedCheck = verifyApkBinary(result.unsignedApk);
  assert.equal(unsignedCheck.validZip, true);
  assert.equal(unsignedCheck.aligned4Byte, true);
  assert.equal(unsignedCheck.hasManifest, true);
  assert.equal(unsignedCheck.hasResourcesArsc, true);
  assert.equal(unsignedCheck.hasClassesDex, true);
  assert.equal(unsignedCheck.v1JarPresent, false);
  assert.equal(unsignedCheck.v2SignatureValid, false);
  assert.equal(unsignedCheck.v3SignatureValid, false);

  // Signed APK check
  const signedCheck = verifyApkBinary(result.signedApk);
  assert.equal(signedCheck.validZip, true);
  assert.equal(signedCheck.aligned4Byte, true);
  assert.equal(signedCheck.v1JarPresent, true);
  assert.equal(signedCheck.v2SignatureValid, true);
  assert.equal(signedCheck.v3SignatureValid, true);
  assert.ok(signedCheck.sha256Fingerprint);
  assert.equal(result.verification.passed, true);
  assert.equal(result.verification.signatureInfo.v2ApkSig, true);
  assert.equal(result.verification.signatureInfo.v3ApkSig, true);
  assert.ok(Buffer.from(result.keyMaterial.pkcs12Base64, 'base64').length > 500);
});

test('Zip-Slip protection rejects traversal paths', () => {
  assert.equal(sanitizeZipEntryPath('../etc/passwd'), null);
  assert.equal(sanitizeZipEntryPath('foo/../../bar'), null);
  assert.equal(sanitizeZipEntryPath('/abs/path.txt'), 'abs/path.txt');
  assert.equal(sanitizeZipEntryPath('assets/app.html'), 'assets/app.html');
});

test('ZIP pipeline inspects, auto-fixes uncompiled manifest/missing DEX, and packages valid signed APK', async () => {
  const zip = new JSZip();
  zip.file(
    'AndroidManifest.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.legacy.timer"
    android:versionCode="2"
    android:versionName="1.1">
  <uses-permission android:name="android.permission.VIBRATE" />
  <application android:label="Legacy Timer" android:usesCleartextTraffic="true" />
</manifest>`,
  );
  zip.file('assets/index.html', '<!doctype html><html><body><h1>Timer</h1></body></html>');
  const zipBuf = await zip.generateAsync({ type: 'nodebuffer' });

  const extracted = await inspectAndExtractZip(zipBuf);
  assert.equal(extracted.inspection.manifestFormat, 'text-xml');
  assert.equal(extracted.inspection.hasClassesDex, false);
  assert.equal(extracted.inspection.detectedPackageName, 'com.legacy.timer');

  const prepared = prepareEntriesFromUploadedZip(extracted, {
    targetProfile: 'android-16-samsung',
  });
  assert.equal(prepared.packageName, 'com.legacy.timer');
  assert.ok(prepared.autoFixes.length >= 3);

  const keyMat = generateSigningKeyMaterial(prepared.appName);
  const signed = packageApk(prepared.apkEntries, keyMat);
  const verified = verifyApkBinary(signed);
  assert.equal(verified.validZip, true);
  assert.equal(verified.aligned4Byte, true);
  assert.equal(verified.v2SignatureValid, true);
  assert.equal(verified.v3SignatureValid, true);
  assert.equal(verified.manifest?.targetSdkVersion, 36);
  assert.equal(verified.manifest?.usesCleartextTraffic, false);
});
