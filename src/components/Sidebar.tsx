import { Hammer, Layers, ShieldCheck, Settings } from 'lucide-react';

export type StudioTab = 'builder' | 'apps' | 'inspector' | 'settings';

interface SidebarProps {
  activeTab: StudioTab;
  onSelectTab: (tab: StudioTab) => void;
  appCount: number;
}

const NAV_ITEMS: Array<{
  id: StudioTab;
  label: string;
  shortLabel: string;
  icon: typeof Hammer;
}> = [
  { id: 'builder', label: 'Build Studio', shortLabel: 'Build', icon: Hammer },
  { id: 'apps', label: 'Built Apps', shortLabel: 'Apps', icon: Layers },
  { id: 'inspector', label: 'QA & Inspector', shortLabel: 'Inspect', icon: ShieldCheck },
  { id: 'settings', label: 'Settings & APK', shortLabel: 'Settings', icon: Settings },
];

export function Sidebar({ activeTab, onSelectTab, appCount }: SidebarProps) {
  return (
    <>
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-slate-200 bg-white">
        <div className="px-5 py-5 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center font-display font-bold text-sm shrink-0">
              DF
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm text-slate-900 truncate">
                DroidForge Studio
              </div>
              <div className="text-xs text-slate-500 truncate">
                Native Android APK Suite
              </div>
            </div>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600 ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'apps' && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      isActive ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {appCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-5 py-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <div className="font-medium text-slate-700">Target Compatibility</div>
          <div>Android 7.0 – 16 (API 36)</div>
          <div>Samsung One UI · DeX · Fold</div>
        </div>
      </aside>

      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-4 h-16"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-1 text-xs font-medium min-h-[44px] transition-colors ${
                isActive ? 'text-blue-700' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
