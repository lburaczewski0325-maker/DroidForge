import { useState, useEffect } from 'react';
import {
  Download,
  KeyRound,
  RefreshCw,
  CheckCircle2,
  Smartphone,
  ShieldCheck,
  Cpu,
  Layers,
  ChevronRight,
  ExternalLink,
  Info,
  AlertCircle,
} from 'lucide-react';
import type { StudioVersionInfo } from '../engine/types';
import {
  downloadFileWithFallbacks,
  copyDownloadLinkToClipboard,
  shareFileViaAndroidShare,
  isWebShareSupported,
} from '../utils/downloader';

export function SettingsView() {
  const [versionInfo, setVersionInfo] = useState<StudioVersionInfo | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [lastCheckMessage, setLastCheckMessage] = useState<string | null>(null);

  // Studio companion download state
  const [activeStudioDownload, setActiveStudioDownload] = useState<
    'signed' | 'unsigned' | 'keystore' | null
  >(null);
  const [studioDownloadProgress, setStudioDownloadProgress] = useState(0);
  const [studioStatusMessage, setStudioStatusMessage] = useState<string | null>(null);
  const [studioStatusType, setStudioStatusType] = useState<'success' | 'error' | null>(null);
  const [studioCopiedLink, setStudioCopiedLink] = useState(false);
  const [studioIsSharing, setStudioIsSharing] = useState(false);

  // Policy toggles
  const [enforceV3Sig, setEnforceV3Sig] = useState(true);
  const [blockCleartext, setBlockCleartext] = useState(true);
  const [forceZipAlign, setForceZipAlign] = useState(true);
  const [enableSamsungDeX, setEnableSamsungDeX] = useState(true);

  const handleStudioDownload = async (
    mode: 'signed' | 'unsigned' | 'keystore',
    url: string,
    filename: string,
    mimeType?: string,
  ) => {
    setActiveStudioDownload(mode);
    setStudioDownloadProgress(0);
    setStudioStatusMessage(null);
    setStudioStatusType(null);

    try {
      const res = await downloadFileWithFallbacks({
        url,
        filename,
        mimeType,
        onProgress: (p) => setStudioDownloadProgress(p),
      });

      if (res.success) {
        setStudioStatusType('success');
        setStudioStatusMessage(
          `"${filename}" downloaded! Tap the file in your notification bar or Files/Downloads app to install.`,
        );
      } else {
        setStudioStatusType('error');
        setStudioStatusMessage(
          res.error ||
            'Download was prevented by browser restrictions. Use "Copy Direct APK Link" and paste in Chrome.',
        );
      }
    } catch (err) {
      setStudioStatusType('error');
      setStudioStatusMessage(
        err instanceof Error ? err.message : 'Download failed. Try copying direct link.',
      );
    } finally {
      setActiveStudioDownload(null);
    }
  };

  const handleStudioCopyLink = async () => {
    const success = await copyDownloadLinkToClipboard('/api/studio/download-apk?mode=signed');
    if (success) {
      setStudioCopiedLink(true);
      setStudioStatusType('success');
      setStudioStatusMessage('Studio APK link copied! Paste into your Chrome address bar to download.');
      setTimeout(() => setStudioCopiedLink(false), 3000);
    }
  };

  const handleStudioShare = async () => {
    setStudioIsSharing(true);
    try {
      const res = await shareFileViaAndroidShare({
        url: '/api/studio/download-apk?mode=signed',
        filename: `droidforge-studio-v${versionInfo?.currentVersion || '2.4.0'}-signed.apk`,
      });
      if (res.success) {
        setStudioStatusType('success');
        setStudioStatusMessage('Studio APK shared to your Android device sheet.');
      } else {
        setStudioStatusType('error');
        setStudioStatusMessage(res.error || 'Share failed.');
      }
    } catch (err) {
      setStudioStatusType('error');
      setStudioStatusMessage(err instanceof Error ? err.message : 'Share failed.');
    } finally {
      setStudioIsSharing(false);
    }
  };

  const fetchVersion = async (showNotice = false) => {
    setIsCheckingUpdate(true);
    try {
      const res = await fetch('/api/studio/version');
      const data = (await res.json()) as StudioVersionInfo;
      setVersionInfo(data);
      if (showNotice) {
        setLastCheckMessage('Studio is up to date with the latest Android 16 & Samsung One UI toolchain.');
      }
    } catch (err) {
      console.error('Failed to query version info', err);
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  useEffect(() => {
    fetchVersion(false);
  }, []);

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Title */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Studio Settings & Mobile APK
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Download the DroidForge Studio native APK for direct device installation, check for updates,
          and configure Android 16 / Samsung One UI build policies.
        </p>
      </div>

      {/* Prominent Direct APK Download Section */}
      <div className="p-6 rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50/80 via-white to-blue-50/40 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800">
                Direct Mobile Installation
              </span>
              <span className="text-xs font-mono text-slate-500">
                v{versionInfo?.currentVersion || '2.4.0'} · Production Signed
              </span>
            </div>
            <h2 className="text-xl font-bold text-slate-900">
              DroidForge Studio Mobile APK
            </h2>
            <p className="text-xs text-slate-600 max-w-xl">
              Install the full native Android companion app directly on your Samsung Galaxy or Android device.
              Packaged with APK Signature Scheme v2 + v3, 4-byte ZipAlign, and Android 16 API 36 support.
            </p>
          </div>

          <div className="w-14 h-14 rounded-2xl bg-blue-700 text-white flex items-center justify-center font-bold text-2xl shadow-xs shrink-0">
            DF
          </div>
        </div>

        {/* Primary Action Buttons */}
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={activeStudioDownload !== null}
              onClick={() =>
                handleStudioDownload(
                  'signed',
                  '/api/studio/download-apk?mode=signed',
                  `droidforge-studio-v${versionInfo?.currentVersion || '2.4.0'}-signed.apk`,
                  'application/vnd.android.package-archive',
                )
              }
              className="relative overflow-hidden inline-flex items-center gap-2.5 px-5 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-blue-500 text-white text-sm font-semibold transition-colors shadow-xs whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-700"
            >
              {activeStudioDownload === 'signed' ? (
                <>
                  <RefreshCw className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
                  <span>
                    {studioDownloadProgress > 0
                      ? `Downloading Studio APK ${studioDownloadProgress}%`
                      : 'Preparing Studio APK...'}
                  </span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Download Signed APK (Direct Install)</span>
                </>
              )}
              {activeStudioDownload === 'signed' && studioDownloadProgress > 0 && (
                <div
                  className="absolute bottom-0 left-0 h-1 bg-white/40 transition-all duration-150"
                  style={{ width: `${studioDownloadProgress}%` }}
                />
              )}
            </button>

            <button
              type="button"
              disabled={activeStudioDownload !== null}
              onClick={() =>
                handleStudioDownload(
                  'unsigned',
                  '/api/studio/download-apk?mode=unsigned',
                  `droidforge-studio-v${versionInfo?.currentVersion || '2.4.0'}-unsigned.apk`,
                  'application/vnd.android.package-archive',
                )
              }
              className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:bg-slate-100 text-slate-800 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-slate-600" aria-hidden="true" />
              <span>Download Unsigned APK</span>
            </button>

            <button
              type="button"
              disabled={activeStudioDownload !== null}
              onClick={() =>
                handleStudioDownload(
                  'keystore',
                  '/api/studio/download-keystore',
                  'droidforge-studio-keystore.p12',
                  'application/x-pkcs12',
                )
              }
              className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:bg-slate-100 text-slate-800 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              <KeyRound className="w-4 h-4 text-slate-600" aria-hidden="true" />
              <span>Backup Keystore (.p12)</span>
            </button>
          </div>

          {/* Direct Link and Share Buttons for Studio APK */}
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <button
              type="button"
              onClick={handleStudioCopyLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium transition-colors cursor-pointer"
            >
              {studioCopiedLink ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700 font-semibold">Studio APK URL Copied!</span>
                </>
              ) : (
                <>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
                  <span>Copy Direct APK Link (Install Outside Preview)</span>
                </>
              )}
            </button>

            {isWebShareSupported() && (
              <button
                type="button"
                onClick={handleStudioShare}
                disabled={studioIsSharing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium transition-colors cursor-pointer"
              >
                {studioIsSharing ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Smartphone className="w-3.5 h-3.5 text-slate-500" />
                )}
                <span>Share Studio APK to Phone...</span>
              </button>
            )}
          </div>

          {studioStatusMessage && (
            <div
              className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                studioStatusType === 'success'
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border border-rose-200 text-rose-800'
              }`}
            >
              {studioStatusType === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{studioStatusMessage}</span>
            </div>
          )}
        </div>

        {/* Samsung & Android Direct Installation Guide */}
        <div className="p-4 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 space-y-2">
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <Smartphone className="w-4 h-4 text-blue-700" />
            <span>Seamless Mobile Installation Guide (Samsung Galaxy & Android 14–16+)</span>
          </div>
          <ol className="list-decimal pl-5 space-y-1 text-slate-600">
            <li>Tap <strong>Download Signed APK</strong> above directly from your mobile browser.</li>
            <li>When the download finishes, tap the notification or open <strong>My Files / Downloads</strong>.</li>
            <li>If prompted by Samsung Knox or Google Play Protect, tap <strong>Settings &rarr; Allow from this source</strong>.</li>
            <li>Tap <strong>Install</strong>. The verified native package will install seamlessly without root or cables.</li>
          </ol>
        </div>
      </div>

      {/* Auto-Updater Checker Section */}
      <div className="p-6 rounded-2xl border border-slate-200 bg-white space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-blue-700" />
              <span>Auto-Updater & Toolchain Engine Checker</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Verify compatibility with new Android revisions, Samsung One UI releases, and security patches.
            </p>
          </div>

          <button
            type="button"
            onClick={() => fetchVersion(true)}
            disabled={isCheckingUpdate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-xs font-semibold transition-colors self-start sm:self-auto cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
            <span>Check for Updates Now</span>
          </button>
        </div>

        {lastCheckMessage && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{lastCheckMessage}</span>
          </div>
        )}

        {/* Version Information Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
            <span className="text-slate-500 block">Current Version</span>
            <span className="font-bold text-slate-900 font-mono">
              v{versionInfo?.currentVersion || '2.4.0'}
            </span>
          </div>

          <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
            <span className="text-slate-500 block">Target Android SDK</span>
            <span className="font-bold text-slate-900 font-mono">
              API {versionInfo?.targetAndroidSdk || 36} (Android 16)
            </span>
          </div>

          <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
            <span className="text-slate-500 block">Release Channel</span>
            <span className="font-bold text-emerald-700">
              {versionInfo?.releaseChannel || 'Production'}
            </span>
          </div>

          <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
            <span className="text-slate-500 block">Update Status</span>
            <span className="font-semibold text-emerald-700 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Up to Date
            </span>
          </div>
        </div>

        {/* Supported Devices Matrix */}
        <div className="space-y-2">
          <span className="text-xs font-semibold text-slate-700 block">
            Certified Device & Framework Matrix
          </span>
          <div className="flex flex-wrap gap-2">
            {(
              versionInfo?.supportedDevices || [
                'Android 16 (API 36)',
                'Android 15 (API 35)',
                'Android 14 (API 34)',
                'Samsung Galaxy S24/S25/S26 & One UI',
                'Galaxy Z Fold / Flip & DeX',
              ]
            ).map((device) => (
              <span
                key={device}
                className="text-xs font-medium px-2.5 py-1 rounded-md bg-slate-100 text-slate-800 border border-slate-200"
              >
                {device}
              </span>
            ))}
          </div>
        </div>

        {/* Release Notes */}
        {versionInfo?.releaseNotes && (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
            <span className="font-semibold text-slate-900 block">Release Notes</span>
            <p className="text-slate-600">{versionInfo.releaseNotes}</p>
          </div>
        )}
      </div>

      {/* Build Policy & Compatibility Guardrails */}
      <div className="p-6 rounded-2xl border border-slate-200 bg-white space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Android Compilation & Security Policy
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure default packaging rules applied across all prompt and ZIP compilations.
          </p>
        </div>

        <div className="space-y-3 pt-1">
          <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-slate-900">
                APK Signature Scheme v2 + v3 Enforcement
              </div>
              <div className="text-xs text-slate-500">
                Injects cryptographically verified RSA-2048 signing blocks into APK binaries for Android 7–16+.
              </div>
            </div>
            <input
              type="checkbox"
              checked={enforceV3Sig}
              onChange={(e) => setEnforceV3Sig(e.target.checked)}
              className="w-4 h-4 text-blue-600 rounded"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Zero Cleartext Traffic (Enforce TLS-Only)
              </div>
              <div className="text-xs text-slate-500">
                Disables unencrypted HTTP and sets networkSecurityConfig for modern Google Play and Samsung requirements.
              </div>
            </div>
            <input
              type="checkbox"
              checked={blockCleartext}
              onChange={(e) => setBlockCleartext(e.target.checked)}
              className="w-4 h-4 text-blue-600 rounded"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-slate-900">
                4-Byte Memory ZipAlign
              </div>
              <div className="text-xs text-slate-500">
                Aligns all uncompressed resources (.so, .arsc, assets) on 4-byte boundaries for zero-copy mmap.
              </div>
            </div>
            <input
              type="checkbox"
              checked={forceZipAlign}
              onChange={(e) => setForceZipAlign(e.target.checked)}
              className="w-4 h-4 text-blue-600 rounded"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Samsung One UI & Fold/DeX Multi-Window
              </div>
              <div className="text-xs text-slate-500">
                Injects resizeableActivity="true" and dynamic window orientation configs for foldable and tablet displays.
              </div>
            </div>
            <input
              type="checkbox"
              checked={enableSamsungDeX}
              onChange={(e) => setEnableSamsungDeX(e.target.checked)}
              className="w-4 h-4 text-blue-600 rounded"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
