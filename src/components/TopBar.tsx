import React from 'react';
import { LogOut } from 'lucide-react';
import { PortalTab } from '../types/depot';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  activeTab: PortalTab;
  onSelectTab: (tab: PortalTab) => void;
  onExportBackup: () => void;
  onLogout: () => void;
}

const TAB_TITLES: Record<PortalTab, string> = {
  home: 'Dashboard',
  rangpur_report: 'Rangpur Depot Report',
  weekly_collection: 'Weekly Collection',
  national_forecast: 'National Forecast',
  store: 'Stock',
  ledger: 'Transaction',
  reports: 'Reports',
  accounts: 'Accounts',
  doctors_honorarium: 'Doctors Honorarium',
  settings: 'Settings',
};

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  onExportBackup,
  onLogout,
}) => {
  return (
    <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
      <div className="flex w-full h-[52px] md:h-[56px] items-center justify-between gap-3 px-3 sm:px-4">
        {/* Mobile Brand Wordmark */}
        <button
          type="button"
          onClick={() => window.location.reload()}
          title="Refresh app"
          aria-label="Refresh RANGPUR DEPOT"
          className="md:hidden text-left text-base font-bold tracking-tight text-black hover:text-black transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-600"
        >
          RANGPUR DEPOT
        </button>

        {/* Desktop Active Section Heading (aligned left) */}
        <div className="hidden md:flex items-center gap-3 min-w-0">
          <h1 className="text-base font-semibold tracking-tight text-black truncate">
            {TAB_TITLES[activeTab]}
          </h1>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton
            onFallbackAction={onExportBackup}
            fallbackLabel="Export Backup"
          />
          <button
            type="button"
            onClick={onLogout}
            title="Logout"
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-rose-100 min-h-[34px] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </div>
    </header>
  );
};
