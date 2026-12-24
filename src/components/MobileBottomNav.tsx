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
  TrendingUp,
} from 'lucide-react';
import { PortalTab } from '../types/depot';

interface MobileBottomNavProps {
  activeTab: PortalTab;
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
  { id: 'weekly_collection', label: 'Weekly', title: 'Weekly Collection', Icon: CalendarDays },
  { id: 'national_forecast', label: 'Forecast', title: 'National Forecast', Icon: TrendingUp },
  { id: 'store', label: 'Stock', title: 'Stock', Icon: Package },
  { id: 'ledger', label: 'Ledger', title: 'Transaction', Icon: ReceiptText },
  { id: 'reports', label: 'Reports', Icon: BarChart3 },
  { id: 'accounts', label: 'Accounts', Icon: Landmark },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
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
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              title={title || label}
              onClick={() => onSelectTab(id)}
              className={`relative flex flex-1 shrink-0 flex-col items-center justify-center min-h-[44px] min-w-[54px] px-1 rounded-lg transition-colors cursor-pointer ${
                isActive ? 'bg-blue-50 text-blue-700 font-semibold' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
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
