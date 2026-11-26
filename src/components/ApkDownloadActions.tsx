import { useState } from 'react';
import {
  Download,
  KeyRound,
  FileCode2,
  Shield,
  Copy,
  Check,
  Share2,
  AlertCircle,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import type { BuiltAppRecord } from '../engine/types';
import { formatBytes } from '../utils/formatters';
import {
  downloadFileWithFallbacks,
  copyDownloadLinkToClipboard,
  shareFileViaAndroidShare,
  isWebShareSupported,
} from '../utils/downloader';

interface ApkDownloadActionsProps {
  app: BuiltAppRecord;
  compact?: boolean;
}

type DownloadType = 'signed' | 'unsigned' | 'keystore' | 'keystore-info' | 'source' | null;

export function ApkDownloadActions({ app, compact = false }: ApkDownloadActionsProps) {
  const latest = app.history[0];
  const signedSize = formatBytes(latest?.signedApkSize);
  const unsignedSize = formatBytes(latest?.unsignedApkSize);

  const [activeDownload, setActiveDownload] = useState<DownloadType>(null);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusType, setStatusType] = useState<'success' | 'error' | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isSharing, setIsSharing] = useState(false);

  const slug = app.appName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'app';
  const signedApkUrl = `/api/apps/${encodeURIComponent(app.id)}/download/apk?mode=signed`;
  const unsignedApkUrl = `/api/apps/${encodeURIComponent(app.id)}/download/apk?mode=unsigned`;
  const keystoreUrl = `/api/apps/${encodeURIComponent(app.id)}/download/keystore`;
  const keystoreInfoUrl = `/api/apps/${encodeURIComponent(app.id)}/download/keystore-info`;
  const sourceUrl = `/api/apps/${encodeURIComponent(app.id)}/download/source`;

  const handleDownload = async (
    type: DownloadType,
    url: string,
    filename: string,
    mimeType?: string,
  ) => {
    setActiveDownload(type);
    setDownloadProgress(0);
    setStatusMessage(null);
    setStatusType(null);

    try {
      const res = await downloadFileWithFallbacks({
        url,
        filename,
        mimeType,
        onProgress: (p) => setDownloadProgress(p),
      });

      if (res.success) {
        setStatusType('success');
        setStatusMessage(
          `"${filename}" downloaded successfully! On Android, tap the file in your notification bar or Files/Downloads app to install.`,
        );
      } else {
        setStatusType('error');
        setStatusMessage(
          res.error ||
            'Download was prevented by browser restrictions. Use "Copy Direct Link" below and paste it in Chrome.',
        );
      }
    } catch (err) {
      setStatusType('error');
      setStatusMessage(
        err instanceof Error ? err.message : 'Download failed. Try copying the direct link.',
      );
    } finally {
      setActiveDownload(null);
    }
  };

  const handleCopyLink = async () => {
    const success = await copyDownloadLinkToClipboard(signedApkUrl);
    if (success) {
      setCopiedLink(true);
      setStatusType('success');
      setStatusMessage('Signed APK direct URL copied to clipboard! Paste into your browser address bar to download.');
      setTimeout(() => setCopiedLink(false), 3000);
    } else {
      setStatusType('error');
      setStatusMessage('Failed to copy link. Please manually copy the URL.');
    }
  };

  const handleShare = async () => {
    setIsSharing(true);
    setStatusMessage(null);
    try {
      const filename = `${slug}-v${app.currentVersionName}-signed.apk`;
      const res = await shareFileViaAndroidShare({
        url: signedApkUrl,
        filename,
      });
      if (res.success) {
        setStatusType('success');
        setStatusMessage('APK shared to your Android system sheet!');
      } else {
        setStatusType('error');
        setStatusMessage(res.error || 'Sharing failed.');
      }
    } catch (err) {
      setStatusType('error');
      setStatusMessage(err instanceof Error ? err.message : 'Share failed.');
    } finally {
      setIsSharing(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Primary Action Buttons */}
      <div className={`grid gap-2.5 ${compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-3'}`}>
        {/* Signed APK Download Button */}
        <button
          type="button"
          onClick={() =>
            handleDownload(
              'signed',
              signedApkUrl,
              `${slug}-v${app.currentVersionName}-signed.apk`,
              'application/vnd.android.package-archive',
            )
          }
          disabled={activeDownload !== null}
          className="relative overflow-hidden inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-blue-500 text-white text-sm font-semibold transition-colors shadow-xs cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        >
          {activeDownload === 'signed' ? (
            <>
              <RefreshCw className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
              <span>
                {downloadProgress > 0 ? `Downloading ${downloadProgress}%` : 'Preparing APK...'}
              </span>
            </>
          ) : (
            <>
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Signed APK ({signedSize})</span>
            </>
          )}

          {activeDownload === 'signed' && downloadProgress > 0 && (
            <div
              className="absolute bottom-0 left-0 h-1 bg-white/40 transition-all duration-150"
              style={{ width: `${downloadProgress}%` }}
            />
          )}
        </button>

        {/* Unsigned APK Download Button */}
        <button
          type="button"
          onClick={() =>
            handleDownload(
              'unsigned',
              unsignedApkUrl,
              `${slug}-v${app.currentVersionName}-unsigned.apk`,
              'application/vnd.android.package-archive',
            )
          }
          disabled={activeDownload !== null}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:bg-slate-100 text-slate-800 text-sm font-medium transition-colors shadow-xs cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          {activeDownload === 'unsigned' ? (
            <>
              <RefreshCw className="w-4 h-4 shrink-0 animate-spin text-slate-600" aria-hidden="true" />
              <span>
                {downloadProgress > 0 ? `Downloading ${downloadProgress}%` : 'Preparing...'}
              </span>
            </>
          ) : (
            <>
              <Shield className="w-4 h-4 shrink-0 text-slate-600" aria-hidden="true" />
              <span>Unsigned APK ({unsignedSize})</span>
            </>
          )}
        </button>

        {/* Keystore Backup Download Button */}
        <button
          type="button"
          onClick={() =>
            handleDownload(
              'keystore',
              keystoreUrl,
              `${slug}-release-keystore.p12`,
              'application/x-pkcs12',
            )
          }
          disabled={activeDownload !== null}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:bg-slate-100 text-slate-800 text-sm font-medium transition-colors shadow-xs cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          {activeDownload === 'keystore' ? (
            <>
              <RefreshCw className="w-4 h-4 shrink-0 animate-spin text-slate-600" aria-hidden="true" />
              <span>Saving Keystore...</span>
            </>
          ) : (
            <>
              <KeyRound className="w-4 h-4 shrink-0 text-slate-600" aria-hidden="true" />
              <span>Keystore (.p12)</span>
            </>
          )}
        </button>
      </div>

      {/* Status Notice if any */}
      {statusMessage && (
        <div
          className={`p-3 rounded-xl text-xs flex items-start gap-2.5 ${
            statusType === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border border-rose-200 text-rose-900'
          }`}
        >
          {statusType === 'success' ? (
            <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          )}
          <div className="flex-1">
            <span>{statusMessage}</span>
          </div>
        </div>
      )}

      {/* Auxiliary Actions & Direct Link Strip */}
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 pt-0.5">
        <button
          type="button"
          onClick={handleCopyLink}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium transition-colors cursor-pointer"
        >
          {copiedLink ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-600" />
              <span className="text-emerald-700 font-semibold">Link Copied!</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-slate-500" />
              <span>Copy Direct Download Link</span>
            </>
          )}
        </button>

        {isWebShareSupported() && (
          <button
            type="button"
            onClick={handleShare}
            disabled={isSharing}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium transition-colors cursor-pointer"
          >
            {isSharing ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Share2 className="w-3.5 h-3.5 text-slate-500" />
            )}
            <span>Share APK to Phone...</span>
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            handleDownload(
              'keystore-info',
              keystoreInfoUrl,
              `${slug}-keystore-backup-info.json`,
              'application/json',
            )
          }
          className="inline-flex items-center gap-1 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
        >
          <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Keystore Backup (.json)</span>
        </button>

        <span aria-hidden="true" className="text-slate-300">·</span>

        <button
          type="button"
          onClick={() =>
            handleDownload(
              'source',
              sourceUrl,
              `${slug}-android-source.zip`,
              'application/zip',
            )
          }
          className="inline-flex items-center gap-1 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
        >
          <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Kotlin Source (.zip)</span>
        </button>
      </div>
    </div>
  );
}
