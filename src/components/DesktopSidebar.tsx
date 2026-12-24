import React from 'react';
import {
  BarChart3,
  CalendarDays,
  Cloud,
  Download,
  FileSpreadsheet,
  HardDrive,
  Landmark,
  LayoutDashboard,
  LogOut,
  Package,
  ReceiptText,
  Settings,
  TrendingUp,
} from 'lucide-react';
import { PortalTab } from '../types/depot';

interface DesktopSidebarProps {
  activeTab: PortalTab;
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
  { id: 'weekly_collection', label: 'Weekly Collection', Icon: CalendarDays },
  { id: 'national_forecast', label: 'National Forecast', Icon: TrendingUp },
  { id: 'store', label: 'Stock', Icon: Package },
  { id: 'ledger', label: 'Transaction', Icon: ReceiptText },
  { id: 'reports', label: 'Reports', Icon: BarChart3 },
  { id: 'accounts', label: 'Accounts', Icon: Landmark },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({
  activeTab,
  onSelectTab,
  pendingDepositCount,
  cloudSynced,
  driveConnected = false,
  driveActive = false,
  driveBusy = false,
  onOneClickDrive,
  onOpenCloudSync,
  onExportBackup,
  onLogout,
}) => {
  return (
    <aside
      aria-label="Dashboard sidebar navigation"
      className="no-print hidden md:flex md:fixed md:inset-y-0 md:left-0 md:w-60 md:flex-col z-40 border-r border-slate-200 bg-white"
    >
      {/* Brand Block */}
      <div className="flex h-[56px] shrink-0 items-center border-b border-slate-200 px-5">
        <button
          type="button"
          onClick={() => window.location.reload()}
          title="Refresh app"
          aria-label="Refresh RANGPUR DEPOT"
          className="text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-600 group"
        >
          <span className="block text-base font-bold tracking-tight text-black group-hover:text-black transition-colors whitespace-nowrap">
            RANGPUR DEPOT
          </span>
        </button>
      </div>

      {/* Left-side Navigation Options */}
      <nav aria-label="Primary sidebar navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {SIDEBAR_ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              data-sidebar-tab={id}
              onClick={() => onSelectTab(id)}
              className={`w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                isActive
                  ? 'bg-sky-50 text-black font-semibold border border-sky-200'
                  : 'text-black border border-transparent hover:bg-slate-50 hover:text-black'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{label}</span>
              </span>
              {id === 'ledger' && pendingDepositCount > 0 && (
                <span className="font-mono-num text-xs font-bold text-black shrink-0">
                  {pendingDepositCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer Actions */}
      <div className="shrink-0 border-t border-slate-200 bg-slate-50/60 p-3">
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-black hover:bg-rose-50 transition-colors cursor-pointer"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span className="truncate">Logout</span>
        </button>
      </div>
    </aside>
  );
};
