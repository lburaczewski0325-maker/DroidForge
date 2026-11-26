import { useState } from 'react';
import {
  Search,
  PlusCircle,
  RefreshCw,
  FileCheck2,
  Trash2,
  ShieldCheck,
  Smartphone,
  Upload,
  Sparkles,
  X,
  History,
  AlertCircle,
} from 'lucide-react';
import type { BuiltAppRecord, TargetDeviceProfile } from '../engine/types';
import { formatBytes, formatProfileLabel, formatShortDate } from '../utils/formatters';
import { ApkDownloadActions } from './ApkDownloadActions';

interface AppsViewProps {
  apps: BuiltAppRecord[];
  onSelectAppForInspector: (app: BuiltAppRecord) => void;
  onAppUpdated: (updated: BuiltAppRecord) => void;
  onAppDeleted: (appId: string) => void;
  onNavigateToBuilder: () => void;
}

export function AppsView({
  apps,
  onSelectAppForInspector,
  onAppUpdated,
  onAppDeleted,
  onNavigateToBuilder,
}: AppsViewProps) {
  const [search, setSearch] = useState('');
  const [updatingApp, setUpdatingApp] = useState<BuiltAppRecord | null>(null);
  const [historyApp, setHistoryApp] = useState<BuiltAppRecord | null>(null);

  // Update modal state
  const [updateMode, setUpdateMode] = useState<'prompt' | 'zip'>('prompt');
  const [featurePrompt, setFeaturePrompt] = useState('');
  const [updateZipFile, setUpdateZipFile] = useState<File | null>(null);
  const [bumpType, setBumpType] = useState<'patch' | 'minor' | 'major'>('minor');
  const [targetProfile, setTargetProfile] = useState<TargetDeviceProfile>('android-16-samsung');
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const filteredApps = apps.filter((app) => {
    const q = search.toLowerCase();
    return (
      app.appName.toLowerCase().includes(q) ||
      app.packageName.toLowerCase().includes(q) ||
      app.description.toLowerCase().includes(q)
    );
  });

  const handleOpenUpdateModal = (app: BuiltAppRecord) => {
    setUpdatingApp(app);
    setFeaturePrompt('');
    setUpdateZipFile(null);
    setBumpType('minor');
    setTargetProfile(app.targetProfile);
    setUpdateError(null);
  };

  const handleCloseUpdateModal = () => {
    setUpdatingApp(null);
    setUpdateError(null);
  };

  const handleExecuteUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!updatingApp) return;

    setIsUpdating(true);
    setUpdateError(null);

    try {
      const formData = new FormData();
      formData.append('bumpType', bumpType);
      formData.append('targetProfile', targetProfile);
      formData.append('signingMode', 'signed');

      if (updateMode === 'zip') {
        if (!updateZipFile) {
          throw new Error('Please select an updated ZIP archive.');
        }
        formData.append('file', updateZipFile);
      } else {
        if (!featurePrompt.trim()) {
          throw new Error('Please describe the features to add or modify.');
        }
        formData.append('featurePrompt', featurePrompt.trim());
      }

      const res = await fetch(`/api/apps/${encodeURIComponent(updatingApp.id)}/update`, {
        method: 'POST',
        body: formData,
      });

      const text = await res.text();
      let data: { app?: BuiltAppRecord; error?: string } | null = null;
      try {
        data = JSON.parse(text);
      } catch {
        const cleanMsg = text.slice(0, 160).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        throw new Error(
          res.ok
            ? 'Update service returned an unparseable response.'
            : `Update service temporarily unavailable (${res.status}): ${cleanMsg || 'Please try again.'}`,
        );
      }

      if (!res.ok || !data?.app) {
        throw new Error(data?.error || `Update failed (${res.status}).`);
      }

      onAppUpdated(data.app);
      setUpdatingApp(null);
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'App update failed.');
    } finally {
      setIsUpdating(false);
    }
  };

  const handleDelete = async (appId: string, appName: string) => {
    if (!confirm(`Are you sure you want to remove "${appName}" and its compiled APK artifacts?`)) {
      return;
    }
    try {
      const res = await fetch(`/api/apps/${encodeURIComponent(appId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Delete failed.');
      }
      onAppDeleted(appId);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Already Built Applications
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage your deployed Android APKs, inspect binary reports, or push feature updates
            with preserved cryptographic signing keystores.
          </p>
        </div>

        <button
          type="button"
          onClick={onNavigateToBuilder}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          <PlusCircle className="w-4 h-4" />
          <span>Build New App</span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by app name, package, or description..."
          className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-600"
        />
      </div>

      {/* App List */}
      {filteredApps.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 space-y-3">
          <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
            <Smartphone className="w-6 h-6" />
          </div>
          <div className="text-base font-semibold text-slate-900">No applications match your search</div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {apps.length === 0
              ? 'No applications have been built yet. Use Build Studio to assemble your first native APK.'
              : 'Try adjusting your search query to find your application.'}
          </p>
          {apps.length === 0 && (
            <button
              type="button"
              onClick={onNavigateToBuilder}
              className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Assemble First APK</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredApps.map((app) => {
            const latestVer = app.history[0];
            const isSigned = app.hasKeystore;

            return (
              <div
                key={app.id}
                className="p-5 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 transition-colors space-y-4"
              >
                {/* App Row Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3.5">
                    {/* Simulated squircle icon */}
                    <div
                      className="w-12 h-12 rounded-2xl flex items-center justify-center text-white font-bold text-lg shrink-0 shadow-xs"
                      style={{ backgroundColor: app.themeColor || '#0F172A' }}
                    >
                      {app.appName.slice(0, 1).toUpperCase()}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-base font-bold text-slate-900 truncate">
                          {app.appName}
                        </h2>
                        <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                          v{app.currentVersionName} (code {app.currentVersionCode})
                        </span>
                        <span className="text-xs text-slate-500">
                          {formatProfileLabel(app.targetProfile)}
                        </span>
                      </div>

                      <div className="text-xs font-mono text-slate-500 mt-0.5 truncate">
                        {app.packageName}
                      </div>

                      <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                        {app.description}
                      </p>
                    </div>
                  </div>

                  {/* Actions Right */}
                  <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => handleOpenUpdateModal(app)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-800 hover:bg-blue-100 text-xs font-semibold transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Update & Add Features</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectAppForInspector(app)}
                      title="Inspect QA and Binary"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-medium transition-colors"
                    >
                      <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>QA Report</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setHistoryApp(app)}
                      title="View release history"
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                      aria-label="Release history"
                    >
                      <History className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(app.id, app.appName)}
                      title="Delete application"
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                      aria-label="Delete app"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Metadata & QA Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-2.5 px-3 bg-slate-50 rounded-xl text-xs border border-slate-100">
                  <div>
                    <span className="text-slate-500 block">Cryptographic Sig</span>
                    <span className="font-medium text-slate-800 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                      {isSigned ? 'RSA-2048 (v1+v2+v3)' : 'Unsigned'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 block">7-Point QA Suite</span>
                    <span className="font-medium text-emerald-700 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {app.latestVerification?.passed ? '7/7 Passed' : 'Review Checks'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 block">Signed APK Size</span>
                    <span className="font-mono text-slate-700">
                      {formatBytes(latestVer?.signedApkSize)}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 block">Last Built</span>
                    <span className="text-slate-700">
                      {formatShortDate(app.updatedAt)}
                    </span>
                  </div>
                </div>

                {/* Direct Download Strip */}
                <div className="pt-1">
                  <ApkDownloadActions app={app} compact={false} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Update & Feature Addition Modal */}
      {updatingApp && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-5 shadow-xl border border-slate-200 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Update & Add Features: {updatingApp.appName}
                </h2>
                <div className="text-xs font-mono text-slate-500 mt-0.5">
                  Package: {updatingApp.packageName} · Keystore preserved
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseUpdateModal}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleExecuteUpdate} className="space-y-4">
              {/* Mode Select */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setUpdateMode('prompt')}
                  className={`px-3 py-1.5 rounded-md transition-colors ${
                    updateMode === 'prompt' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Describe New Features
                </button>
                <button
                  type="button"
                  onClick={() => setUpdateMode('zip')}
                  className={`px-3 py-1.5 rounded-md transition-colors ${
                    updateMode === 'zip' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Upload New Code ZIP
                </button>
              </div>

              {updateMode === 'prompt' ? (
                <div>
                  <label htmlFor="featurePromptInput" className="block text-xs font-semibold text-slate-700 mb-1">
                    What features or fixes do you want to add?
                  </label>
                  <textarea
                    id="featurePromptInput"
                    value={featurePrompt}
                    onChange={(e) => setFeaturePrompt(e.target.value)}
                    rows={4}
                    required
                    placeholder="e.g. Add dark mode toggle, offline CSV export button, and high-contrast color scheme for outdoor visibility."
                    className="w-full p-3 border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-600"
                  />
                  <p className="text-xs text-slate-500 mt-1">
                    Gemini will synthesize the updated Kotlin and runtime logic while keeping existing state intact.
                  </p>
                </div>
              ) : (
                <div>
                  <label htmlFor="updateZipInput" className="block text-xs font-semibold text-slate-700 mb-1">
                    Select Replacement / Updated ZIP
                  </label>
                  <input
                    id="updateZipInput"
                    type="file"
                    accept=".zip"
                    required
                    onChange={(e) => setUpdateZipFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                  />
                </div>
              )}

              {/* Version Bump & Target */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="bumpSelect" className="block text-xs font-semibold text-slate-700 mb-1">
                    Version Bump
                  </label>
                  <select
                    id="bumpSelect"
                    value={bumpType}
                    onChange={(e) => setBumpType(e.target.value as 'patch' | 'minor' | 'major')}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-900 bg-white"
                  >
                    <option value="patch">Patch (+0.0.1) · Bug Fixes</option>
                    <option value="minor">Minor (+0.1.0) · New Features</option>
                    <option value="major">Major (+1.0.0) · Breaking Redesign</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="targetProfileSelectModal" className="block text-xs font-semibold text-slate-700 mb-1">
                    Target Device Profile
                  </label>
                  <select
                    id="targetProfileSelectModal"
                    value={targetProfile}
                    onChange={(e) => setTargetProfile(e.target.value as TargetDeviceProfile)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-900 bg-white"
                  >
                    <option value="android-16-samsung">Android 16 (API 36) · One UI</option>
                    <option value="android-15-universal">Android 15 (API 35) · Universal</option>
                    <option value="android-14-enterprise">Android 14 (API 34) · Enterprise</option>
                  </select>
                </div>
              </div>

              <div className="text-xs text-emerald-800 bg-emerald-50 p-3 rounded-lg border border-emerald-100 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                <span>
                  The app's original RSA-2048 signing keystore will be re-used automatically, ensuring
                  in-place updates on Samsung Galaxy and Android devices without signature mismatch errors.
                </span>
              </div>

              {updateError && (
                <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{updateError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleCloseUpdateModal}
                  disabled={isUpdating}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUpdating}
                  className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 text-white text-xs font-semibold flex items-center gap-2"
                >
                  {isUpdating ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Packaging Update...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Compile & Sign Next Release</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Release History Drawer */}
      {historyApp && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl border border-slate-200 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Release History: {historyApp.appName}
                </h3>
                <div className="text-xs font-mono text-slate-500">
                  {historyApp.history.length} compiled APK versions
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryApp(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              {historyApp.history.map((ver, i) => (
                <div
                  key={`${ver.versionCode}-${i}`}
                  className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-slate-900">
                      v{ver.versionName} (code {ver.versionCode})
                    </span>
                    <span className="text-xs text-slate-500">
                      {formatShortDate(ver.builtAt)}
                    </span>
                  </div>

                  <p className="text-xs text-slate-700">{ver.summary}</p>

                  <div className="flex items-center gap-3 text-xs text-slate-500 pt-1 font-mono">
                    <span>APK: {formatBytes(ver.signedApkSize)}</span>
                    <span>·</span>
                    <span className="truncate max-w-[200px]">SHA-256: {ver.sha256Apk.slice(0, 16)}...</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-2 text-right">
              <button
                type="button"
                onClick={() => setHistoryApp(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Close History
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
