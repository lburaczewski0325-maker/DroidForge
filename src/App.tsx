import { useEffect, useState } from 'react';
import { PlusCircle, ShieldCheck } from 'lucide-react';
import type { BuiltAppRecord } from './engine/types';
import { Sidebar, type StudioTab } from './components/Sidebar';
import { BuilderView } from './components/BuilderView';
import { AppsView } from './components/AppsView';
import { InspectorView } from './components/InspectorView';
import { SettingsView } from './components/SettingsView';

export default function App() {
  const [activeTab, setActiveTab] = useState<StudioTab>('builder');
  const [apps, setApps] = useState<BuiltAppRecord[]>([]);
  const [selectedApp, setSelectedApp] = useState<BuiltAppRecord | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchApps = async () => {
    try {
      const res = await fetch('/api/apps');
      if (res.ok) {
        const data = await res.json();
        setApps(data.apps || []);
        if (data.apps && data.apps.length > 0 && !selectedApp) {
          setSelectedApp(data.apps[0]);
        }
      }
    } catch (err) {
      console.error('Failed to load apps', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchApps();
  }, []);

  const handleAppCreated = (newApp: BuiltAppRecord) => {
    setApps((prev) => [newApp, ...prev.filter((a) => a.id !== newApp.id)]);
    setSelectedApp(newApp);
  };

  const handleAppUpdated = (updatedApp: BuiltAppRecord) => {
    setApps((prev) => prev.map((a) => (a.id === updatedApp.id ? updatedApp : a)));
    setSelectedApp(updatedApp);
    setActiveTab('apps');
  };

  const handleAppDeleted = (appId: string) => {
    setApps((prev) => prev.filter((a) => a.id !== appId));
    if (selectedApp?.id === appId) {
      const remaining = apps.filter((a) => a.id !== appId);
      setSelectedApp(remaining[0] || null);
    }
  };

  const handleOpenInspector = (app: BuiltAppRecord) => {
    setSelectedApp(app);
    setActiveTab('inspector');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract (3 zones separated by gap-8) */}
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('builder')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:text-blue-700 transition-colors text-left"
          >
            DroidForge Studio
          </button>

          {/* Zone 2: 4 clean single-line text navigation links */}
          <nav aria-label="Top navigation" className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setActiveTab('builder')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'builder' ? 'text-slate-900 font-semibold underline underline-offset-8 decoration-2 decoration-blue-600' : ''
              }`}
            >
              Build Studio
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('apps')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'apps' ? 'text-slate-900 font-semibold underline underline-offset-8 decoration-2 decoration-blue-600' : ''
              }`}
            >
              Built Apps ({apps.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('inspector')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'inspector' ? 'text-slate-900 font-semibold underline underline-offset-8 decoration-2 decoration-blue-600' : ''
              }`}
            >
              QA &amp; Inspector
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'settings' ? 'text-slate-900 font-semibold underline underline-offset-8 decoration-2 decoration-blue-600' : ''
              }`}
            >
              Settings &amp; APK
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('builder')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Android App</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace Body */}
      <div className="flex-1 flex max-w-7xl w-full mx-auto pb-20 lg:pb-8">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          appCount={apps.length}
        />

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 min-w-0">
          {isLoading ? (
            <div className="p-12 text-center text-sm text-slate-500">
              Loading DroidForge native workspace...
            </div>
          ) : (
            <>
              {activeTab === 'builder' && (
                <BuilderView
                  onAppCreated={handleAppCreated}
                  onOpenInspector={handleOpenInspector}
                />
              )}

              {activeTab === 'apps' && (
                <AppsView
                  apps={apps}
                  onSelectAppForInspector={handleOpenInspector}
                  onAppUpdated={handleAppUpdated}
                  onAppDeleted={handleAppDeleted}
                  onNavigateToBuilder={() => setActiveTab('builder')}
                />
              )}

              {activeTab === 'inspector' && (
                <InspectorView
                  apps={apps}
                  selectedApp={selectedApp}
                  onSelectApp={setSelectedApp}
                />
              )}

              {activeTab === 'settings' && <SettingsView />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
