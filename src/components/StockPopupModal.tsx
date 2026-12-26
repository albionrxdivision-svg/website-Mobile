import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StockSubPage } from '../types/depot';
import { DepotStockRowValues } from '../data/depotStockCatalog';

export interface StockMenuItem {
  id: StockSubPage;
  title: string;
  field?: keyof DepotStockRowValues;
  description: string;
}

export const STOCK_SUB_PAGES: StockMenuItem[] = [
  {
    id: 'closing_stock',
    title: 'Closing Stock Monthly',
    description: 'Full closing depot stock statement',
  },
  {
    id: 'factory_to_depot',
    title: 'Factory To Depot Monthly',
    field: 'factoryToDepot',
    description: 'Monthly products received from factory to depot',
  },
  {
    id: 'market_returns',
    title: 'Market Returns Monthly',
    field: 'marketReturns',
    description: 'Monthly market return products summary',
  },
  {
    id: 'depot_received',
    title: 'Depot Received Monthly',
    field: 'depotReceived',
    description: 'Monthly inter-depot received products summary',
  },
  {
    id: 'depot_transfer',
    title: 'Depot Transfer Monthly',
    field: 'depotTransfer',
    description: 'Monthly inter-depot transferred products summary',
  },
  {
    id: 'software_stock',
    title: 'Software Stock Monthly',
    field: 'softwareStock',
    description: 'Monthly software stock balance summary',
  },
  {
    id: 'sample_monthly',
    title: 'Sample Monthly',
    field: 'sample',
    description: 'Monthly sample distribution quantity summary',
  },
  {
    id: 'product_price',
    title: 'Product Price',
    description: 'Product price list (TP, VAT, TP+VAT & MRP)',
  },
];

interface StockPopupModalProps {
  isOpen: boolean;
  selectedSubPage: StockSubPage;
  isStockTabActive: boolean;
  onSelectSubPage: (subPage: StockSubPage) => void;
  onClose: () => void;
}

export const StockPopupModal: React.FC<StockPopupModalProps> = ({
  isOpen,
  selectedSubPage,
  isStockTabActive,
  onSelectSubPage,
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
      const trigger = document.querySelector('[data-sidebar-tab="store"]') as HTMLElement | null;
      if (!trigger) {
        setAnchorPos({ top: 120, left: 216 });
        return;
      }
      const rect = trigger.getBoundingClientRect();
      const menuHeight = menuRef.current?.offsetHeight || 320;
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
      aria-label="Stock Menu"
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
          Stock
        </p>

        <div className="space-y-0.5">
          {STOCK_SUB_PAGES.map((item) => {
            const isSelected = isStockTabActive && selectedSubPage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSubPage(item.id)}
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
