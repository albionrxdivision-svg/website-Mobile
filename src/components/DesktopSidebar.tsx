import React from 'react';
import {
  BarChart3,
  CalendarDays,
  FileSpreadsheet,
  Landmark,
  LayoutDashboard,
  LogOut,
  Package,
  ReceiptText,
  Settings,
  Stethoscope,
} from 'lucide-react';
import { PortalTab } from '../types/depot';

interface DesktopSidebarProps {
  activeTab: PortalTab;
  highlightedTab?: PortalTab | null;
  onSelectTab: (tab: PortalTab) => void;
  pendingDepositCount: number;
  cloudSynced: boolean;
  driveConnected?: boolean;
  driveActive?: boolean;
  driveBusy?: boolean;
  onOneClickDrive?: () => void;
  onOpenCloudSync: () => void;
  onExportBackup: () => void;
  onLogout: () => void;
}

const SIDEBAR_ITEMS: Array<{
  id: PortalTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'rangpur_report', label: 'Rangpur Depot Report', Icon: FileSpreadsheet },
  { id: 'doctors_honorarium', label: 'Doctors Honorarium', Icon: Stethoscope },
  { id: 'weekly_collection', label: 'Collection', Icon: CalendarDays },
  { id: 'store', label: 'Stock', Icon: Package },
  { id: 'ledger', label: 'Transaction', Icon: ReceiptText },
  { id: 'reports', label: 'Reports', Icon: BarChart3 },
  { id: 'accounts', label: 'Accounts', Icon: Landmark },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({
  activeTab,
  highlightedTab = null,
  onSelectTab,
  pendingDepositCount,
  onLogout,
}) => {
  return (
    <aside
      aria-label="Dashboard sidebar navigation"
      className="no-print hidden md:flex md:fixed md:inset-y-0 md:left-0 md:w-52 md:flex-col z-40 border-r border-slate-200 bg-white text-slate-900 shadow-xs"
    >
      {/* Brand Block */}
      <div className="flex h-[48px] shrink-0 items-center border-b border-slate-200 px-4">
        <button
          type="button"
          onClick={() => window.location.reload()}
          title="Refresh app"
          aria-label="Refresh RANGPUR DEPOT"
          className="text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 group"
        >
          <span className="block text-[15px] font-bold tracking-tight text-blue-700 group-hover:text-blue-800 transition-colors whitespace-nowrap">
            RANGPUR DEPOT
          </span>
        </button>
      </div>

      {/* Left-side Navigation Options */}
      <nav aria-label="Primary sidebar navigation" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
        {SIDEBAR_ITEMS.map(({ id, label, Icon }) => {
          const effectiveTab = highlightedTab || activeTab;
          const isActive =
            effectiveTab === id ||
            (id === 'weekly_collection' && effectiveTab === 'national_forecast');
          return (
            <button
              key={id}
              type="button"
              data-sidebar-tab={id}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelectTab(id)}
              className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                isActive
                  ? 'bg-blue-50 text-blue-700 font-semibold border border-blue-300 shadow-xs'
                  : 'text-slate-700 border border-transparent hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{label}</span>
              </span>
              {id === 'ledger' && pendingDepositCount > 0 && (
                <span
                  className={`font-mono-num text-[11px] font-bold shrink-0 rounded-full px-1.5 py-0.5 ${
                    isActive ? 'bg-blue-600 text-white' : 'bg-blue-100 text-blue-700'
                  }`}
                >
                  {pendingDepositCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer Actions */}
      <div className="shrink-0 border-t border-slate-200 bg-slate-50/70 p-2.5">
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200/70 hover:text-slate-900 transition-colors cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Logout</span>
        </button>
      </div>
    </aside>
  );
};
