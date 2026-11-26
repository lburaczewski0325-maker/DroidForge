import { useState } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Smartphone,
  Code2,
  RotateCcw,
  Sparkles,
  Layers,
  Wrench,
  Download,
} from 'lucide-react';
import type { BuiltAppRecord } from '../engine/types';
import { formatBytes, formatProfileLabel } from '../utils/formatters';
import { ApkDownloadActions } from './ApkDownloadActions';

interface InspectorViewProps {
  apps: BuiltAppRecord[];
  selectedApp: BuiltAppRecord | null;
  onSelectApp: (app: BuiltAppRecord) => void;
}

export function InspectorView({ apps, selectedApp, onSelectApp }: InspectorViewProps) {
  const activeApp = selectedApp || apps[0] || null;
  const [activeTab, setActiveTab] = useState<'qa' | 'emulator' | 'source'>('qa');
  const [sourceFileIndex, setSourceFileIndex] = useState(0);
  const [deviceScale, setDeviceScale] = useState<'normal' | 'compact'>('normal');
  const [iframeKey, setIframeKey] = useState(1);

  if (!activeApp) {
    return (
      <div className="p-12 text-center bg-white rounded-2xl border border-slate-200">
        <Smartphone className="w-10 h-10 text-slate-400 mx-auto mb-3" />
        <h2 className="text-base font-semibold text-slate-900">No Application Selected</h2>
        <p className="text-xs text-slate-500 mt-1">
          Build or select an application to view its automated verification report and emulator runtime.
        </p>
      </div>
    );
  }

  const ver = activeApp.latestVerification;
  const autoFixes = activeApp.latestAutoFixes;
  const sourceFiles = activeApp.sourceFiles || [];

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Top Header & App Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            QA & Binary Inspector
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Deep bytecode verification, APK signature proof, auto-fix telemetry, and interactive device emulator.
          </p>
        </div>

        {apps.length > 1 && (
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <label htmlFor="appSelect" className="text-xs font-semibold text-slate-600">
              Active App:
            </label>
            <select
              id="appSelect"
              value={activeApp.id}
              onChange={(e) => {
                const found = apps.find((a) => a.id === e.target.value);
                if (found) onSelectApp(found);
              }}
              className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-white"
            >
              {apps.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.appName} (v{a.currentVersionName})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* App Banner Card */}
      <div className="p-5 rounded-2xl border border-slate-200 bg-white space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center text-white font-bold text-lg shrink-0 shadow-xs"
              style={{ backgroundColor: activeApp.themeColor || '#0F172A' }}
            >
              {activeApp.appName.slice(0, 1).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-lg font-bold text-slate-900">{activeApp.appName}</span>
                <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                  v{activeApp.currentVersionName} (code {activeApp.currentVersionCode})
                </span>
                <span className="text-xs text-slate-500">
                  {formatProfileLabel(activeApp.targetProfile)}
                </span>
              </div>
              <div className="text-xs font-mono text-slate-500 mt-0.5">
                {activeApp.packageName}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{ver.passedCount}/{ver.totalChecks} QA Checks Passed</span>
            </span>
          </div>
        </div>

        {/* Download Strip */}
        <div className="border-t border-slate-100 pt-3">
          <ApkDownloadActions app={activeApp} compact={true} />
        </div>
      </div>

      {/* Sub-tab Navigation */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/80 rounded-xl w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('qa')}
          className={`flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
            activeTab === 'qa'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Automated QA Report</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('emulator')}
          className={`flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
            activeTab === 'emulator'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Smartphone className="w-4 h-4" />
          <span>Interactive Device Emulator</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('source')}
          className={`flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
            activeTab === 'source'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Code2 className="w-4 h-4" />
          <span>Kotlin & Gradle Sources</span>
        </button>
      </div>

      {/* Tab 1: QA Scorecard & Auto-Fixes */}
      {activeTab === 'qa' && (
        <div className="space-y-6">
          {/* Auto-Fix Telemetry if any */}
          {autoFixes.length > 0 && (
            <div className="p-5 rounded-2xl border border-blue-200 bg-blue-50/60 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-blue-950 flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-blue-700" />
                  <span>Automatic Engine Remediations ({autoFixes.length} Applied)</span>
                </span>
                <span className="text-xs text-blue-800 font-mono">Zero Crash Guarantee</span>
              </div>
              <p className="text-xs text-blue-900/80">
                DroidForge inspected the archive and automatically corrected these Android 16 / One UI compatibility gaps:
              </p>
              <div className="space-y-2">
                {autoFixes.map((fix) => (
                  <div
                    key={fix.id}
                    className="p-3 bg-white/90 rounded-xl border border-blue-100 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-semibold text-slate-900 block">{fix.issue}</span>
                      <span className="text-slate-600">{fix.fixApplied}</span>
                    </div>
                    <span className="font-mono text-emerald-700 font-semibold uppercase text-[10px] px-2 py-0.5 bg-emerald-50 rounded border border-emerald-200 self-start sm:self-auto shrink-0">
                      Auto-Remediated
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Cryptographic Proof Details */}
          <div className="p-5 rounded-2xl border border-slate-200 bg-white space-y-3">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-700" />
              <span>Cryptographic Signature & Keystore Proof</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <span className="text-slate-500 block">Signature Schemes</span>
                <span className="font-semibold text-slate-900">
                  {ver.signatureInfo.v1Jar ? 'v1 (JAR) + ' : ''}
                  {ver.signatureInfo.v2ApkSig ? 'v2 (APK Sig) + ' : ''}
                  {ver.signatureInfo.v3ApkSig ? 'v3 (Rotation Safe)' : 'Unsigned'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <span className="text-slate-500 block">Key Algorithm</span>
                <span className="font-semibold text-slate-900 font-mono">
                  {ver.signatureInfo.keyAlgorithm || 'N/A'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <span className="text-slate-500 block">Memory Mapping (ZipAlign)</span>
                <span className="font-semibold text-emerald-700">
                  {ver.alignmentInfo.aligned4Byte ? 'Aligned on 4-Byte Boundaries' : 'Unaligned'}
                </span>
              </div>
            </div>

            {ver.signatureInfo.sha256Fingerprint && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                <span className="text-slate-500 block mb-1">Certificate SHA-256 Fingerprint</span>
                <code className="font-mono text-slate-800 break-all select-all">
                  {ver.signatureInfo.sha256Fingerprint}
                </code>
              </div>
            )}
          </div>

          {/* Detailed Verification Checks Grid */}
          <div className="p-5 rounded-2xl border border-slate-200 bg-white space-y-3">
            <h2 className="text-sm font-bold text-slate-900">
              7-Point Structural & Functional Test Suite
            </h2>

            <div className="space-y-2.5">
              {ver.checks.map((check) => {
                const passed = check.status === 'passed';
                return (
                  <div
                    key={check.id}
                    className="p-3.5 rounded-xl border border-slate-100 bg-slate-50/60 flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      {passed ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{check.name}</div>
                        <div className="text-xs text-slate-600 mt-0.5">{check.detail}</div>
                      </div>
                    </div>

                    {check.metric && (
                      <span className="font-mono text-xs font-semibold px-2 py-1 bg-white rounded-md border border-slate-200 text-slate-700 shrink-0">
                        {check.metric}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Interactive Device Emulator */}
      {activeTab === 'emulator' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-600 bg-white p-3 rounded-xl border border-slate-200">
            <span>
              Interactive Android 16 WebView runtime. Test buttons, forms, calculations, and local persistence.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIframeKey((k) => k + 1)}
                className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900 font-medium px-2 py-1 bg-slate-100 hover:bg-slate-200 rounded"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reload Activity</span>
              </button>
            </div>
          </div>

          {/* Android Mobile Frame */}
          <div className="flex justify-center py-4">
            <div
              className={`transition-all bg-slate-900 rounded-[44px] p-3 shadow-2xl border-4 border-slate-700 flex flex-col ${
                deviceScale === 'compact' ? 'w-[340px] h-[640px]' : 'w-[390px] h-[780px]'
              }`}
            >
              {/* Top Notch & Camera Pill */}
              <div className="h-6 flex items-center justify-between px-6 text-[11px] text-slate-400 font-mono">
                <span>9:41</span>
                <div className="w-20 h-4 bg-slate-800 rounded-full" />
                <span>5G · 100%</span>
              </div>

              {/* WebView Screen Surface */}
              <div className="flex-1 rounded-[32px] overflow-hidden bg-white mt-2 relative">
                <iframe
                  key={iframeKey}
                  title="Android App Preview"
                  srcDoc={activeApp.runtimeHtml}
                  sandbox="allow-scripts"
                  className="w-full h-full border-0 select-none"
                />
              </div>

              {/* Android Gesture Bar */}
              <div className="h-5 flex items-center justify-center">
                <div className="w-28 h-1 bg-slate-600 rounded-full" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Kotlin & Gradle Source Files */}
      {activeTab === 'source' && (
        <div className="p-5 rounded-2xl border border-slate-200 bg-white space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Native Android Studio Project Files
              </h2>
              <div className="text-xs text-slate-500">
                Inspect generated Kotlin, Compose, and Gradle files compiled into this APK.
              </div>
            </div>

            <a
              href={`/api/apps/${encodeURIComponent(activeApp.id)}/download/source`}
              download
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold self-start sm:self-auto"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Project ZIP</span>
            </a>
          </div>

          {sourceFiles.length === 0 ? (
            <div className="text-xs text-slate-500 py-6 text-center">
              Source file tree not cached for this release.
            </div>
          ) : (
            <div className="space-y-3">
              {/* File Pill Selector */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
                {sourceFiles.map((f, idx) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => setSourceFileIndex(idx)}
                    className={`px-3 py-1.5 rounded-lg font-mono whitespace-nowrap transition-colors ${
                      sourceFileIndex === idx
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {f.path.split('/').pop()}
                  </button>
                ))}
              </div>

              <div className="text-xs font-mono text-slate-500 px-1">
                Path: <span className="text-slate-800">{sourceFiles[sourceFileIndex]?.path}</span>
              </div>

              {/* Code Surface */}
              <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto max-h-[460px] leading-relaxed border border-slate-800 select-all">
                {sourceFiles[sourceFileIndex]?.content}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
