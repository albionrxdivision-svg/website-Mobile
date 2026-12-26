import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Calendar,
  Compass,
  FileSpreadsheet,
  Globe,
  Landmark,
  MapPin,
  Percent,
  RotateCcw,
  UserCheck,
} from 'lucide-react';
import { ReportCategory } from '../types/depot';

export interface ReportMenuItem {
  id: ReportCategory;
  title: string;
  shortLabel: string;
  subtitle: string;
  Icon: React.ComponentType<{ className?: string }>;
  badgeClass?: string;
  iconColorClass?: string;
}

export const REPORT_CATEGORIES: ReportMenuItem[] = [
  {
    id: 'monthly',
    title: 'Monthly Report',
    shortLabel: 'Monthly',
    subtitle: 'Income, expense, and balance summary',
    Icon: Calendar,
  },
  {
    id: 'mpo_wise',
    title: 'MPO Wise Report',
    shortLabel: 'MPO Wise',
    subtitle: 'TP+VAT sales, deposits, and dues by MPO',
    Icon: UserCheck,
  },
  {
    id: 'depot_wise',
    title: 'Depot Wise Report',
    shortLabel: 'Depot Wise',
    subtitle: 'Consolidated sales, deposits, and dues by depot',
    Icon: Landmark,
  },
  {
    id: 'asm_depot_wise',
    title: 'ASM Depot Wise Report',
    shortLabel: 'ASM Depot',
    subtitle: 'Depot team sales with ASM & RSM summary',
    Icon: Building2,
  },
  {
    id: 'rsm_wise',
    title: 'RSM Area Report',
    shortLabel: 'RSM',
    subtitle: 'Area-wise sales, deposit & dues by RSM / Zonal',
    Icon: Briefcase,
    iconColorClass: 'text-black',
    badgeClass: 'border border-rose-200 bg-rose-50 text-black',
  },
  {
    id: 'rsc_wise',
    title: 'RSC Area Report',
    shortLabel: 'RSC',
    subtitle: 'Area-wise sales, deposit & dues by RSC',
    Icon: Compass,
    iconColorClass: 'text-black',
    badgeClass: 'border border-sky-200 bg-sky-50 text-black',
  },
  {
    id: 'am_wise',
    title: 'AM Area Report',
    shortLabel: 'AM',
    subtitle: 'Area-wise sales, deposit & dues by Area Manager',
    Icon: MapPin,
    iconColorClass: 'text-black',
    badgeClass: 'border border-amber-200 bg-amber-50 text-black',
  },
  {
    id: 'region_wise',
    title: 'Region Wise Report',
    shortLabel: 'Region Wise',
    subtitle: 'Consolidated summary by region and depot',
    Icon: Globe,
  },
  {
    id: 'da_commission',
    title: 'DA (2%) Commission',
    shortLabel: 'DA 2%',
    subtitle: 'Area-matched delivery assistant 2% commission',
    Icon: Percent,
  },
  {
    id: 'sales_sheet',
    title: 'Monthly Sales Sheet',
    shortLabel: 'Sales Sheet',
    subtitle: 'Uploaded TP & TP+VAT monthly sales records',
    Icon: FileSpreadsheet,
  },
  {
    id: 'mpo_return_list',
    title: 'MPO Return List',
    shortLabel: 'MPO Return',
    subtitle: 'Month-wise MPO product & amount returns',
    Icon: RotateCcw,
  },
];

interface ReportsPopupModalProps {
  isOpen: boolean;
  selectedCategory: ReportCategory;
  isReportsTabActive: boolean;
  periodLabel: string;
  onSelectCategory: (category: ReportCategory) => void;
  onClose: () => void;
}

export const ReportsPopupModal: React.FC<ReportsPopupModalProps> = ({
  isOpen,
  selectedCategory,
  isReportsTabActive,
  onSelectCategory,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [anchorPos, setAnchorPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!isOpen) {
      setAnchorPos(null);
      return;
    }

    const computePosition = () => {
      if (window.innerWidth < 768) {
        setAnchorPos(null);
        return;
      }
      const trigger = document.querySelector('[data-sidebar-tab="reports"]') as HTMLElement | null;
      if (!trigger) {
        setAnchorPos({ top: 120, left: 216 });
        return;
      }
      const rect = trigger.getBoundingClientRect();
      const menuHeight = menuRef.current?.offsetHeight || 400;
      const maxTop = Math.max(12, window.innerHeight - menuHeight - 16);
      const top = Math.min(Math.max(12, rect.top), maxTop);
      setAnchorPos({
        top,
        left: rect.right + 8,
      });
    };

    computePosition();
    window.addEventListener('resize', computePosition);
    return () => window.removeEventListener('resize', computePosition);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Reports Menu"
      className={`no-print fixed inset-0 z-50 ${
        anchorPos
          ? 'bg-transparent'
          : 'flex items-center justify-center bg-slate-900/20 p-4'
      }`}
      onClick={onClose}
    >
      <div
        ref={menuRef}
        style={anchorPos ? { top: `${anchorPos.top}px`, left: `${anchorPos.left}px` } : undefined}
        className={`${
          anchorPos ? 'fixed' : 'relative'
        } w-[240px] max-w-[90vw] max-h-[85dvh] overflow-y-auto rounded-lg border border-slate-200/90 bg-white p-1.5 shadow-[0_8px_28px_rgba(15,23,42,0.14)]`}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="px-3 pt-1 pb-1.5 text-[13px] font-semibold text-slate-900">
          Reports
        </p>

        <div className="space-y-0.5">
          {REPORT_CATEGORIES.map((item) => {
            const isSelected = isReportsTabActive && selectedCategory === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectCategory(item.id)}
                className={`block w-full rounded-md px-3 py-1.5 text-left text-[13px] leading-snug transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#EEF6FF] font-medium text-[#2563EB]'
                    : 'font-normal text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {item.title}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
