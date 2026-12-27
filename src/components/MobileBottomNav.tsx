import React from 'react';
import {
  BarChart3,
  CalendarDays,
  FileSpreadsheet,
  Home,
  Landmark,
  Package,
  ReceiptText,
  Settings,
  Stethoscope,
} from 'lucide-react';
import { PortalTab } from '../types/depot';

interface MobileBottomNavProps {
  activeTab: PortalTab;
  highlightedTab?: PortalTab | null;
  onSelectTab: (tab: PortalTab) => void;
  pendingDepositCount: number;
}

const MOBILE_TABS: Array<{
  id: PortalTab;
  label: string;
  title?: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'rangpur_report', label: 'Rangpur', title: 'Rangpur Depot Report', Icon: FileSpreadsheet },
  { id: 'doctors_honorarium', label: 'Honorarium', title: 'Doctors Honorarium', Icon: Stethoscope },
  { id: 'weekly_collection', label: 'Collection', title: 'Collection', Icon: CalendarDays },
  { id: 'store', label: 'Stock', title: 'Stock', Icon: Package },
  { id: 'ledger', label: 'Ledger', title: 'Transaction', Icon: ReceiptText },
  { id: 'reports', label: 'Reports', Icon: BarChart3 },
  { id: 'accounts', label: 'Accounts', Icon: Landmark },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  highlightedTab = null,
  onSelectTab,
  pendingDepositCount,
}) => {
  return (
    <nav
      aria-label="Mobile navigation"
      className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white text-slate-900 pb-safe shadow-[0_-2px_10px_rgba(15,23,42,0.06)]"
    >
      <div className="mx-auto flex h-[58px] items-center overflow-x-auto no-scrollbar px-1">
        {MOBILE_TABS.map(({ id, label, title, Icon }) => {
          const effectiveTab = highlightedTab || activeTab;
          const isActive =
            effectiveTab === id ||
            (id === 'weekly_collection' && effectiveTab === 'national_forecast');
          return (
            <button
              key={id}
              type="button"
              title={title || label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelectTab(id)}
              className={`relative flex flex-1 shrink-0 flex-col items-center justify-center min-h-[44px] min-w-[54px] px-1 rounded-lg transition-colors cursor-pointer ${
                isActive ? 'bg-blue-50 text-blue-700 font-semibold ring-1 ring-inset ring-blue-300' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <div className="relative">
                <Icon className="h-[17px] w-[17px]" />
                {id === 'ledger' && pendingDepositCount > 0 && (
                  <span className="absolute -right-2 -top-1 font-mono-num text-[9px] font-bold text-blue-700">
                    {pendingDepositCount}
                  </span>
                )}
              </div>
              <span className="mt-1 text-[8.5px] font-medium tracking-tight whitespace-nowrap truncate max-w-full">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
