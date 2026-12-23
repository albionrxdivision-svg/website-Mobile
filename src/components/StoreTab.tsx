import React from 'react';
import { Member } from '../types/depot';
import { ClosingDepotStockReport } from './ClosingDepotStockReport';

interface StoreTabProps {
  members?: Member[];
  adjResetNonce?: number;
  onSheetPrefsChange?: () => void;
}

export const StoreTab: React.FC<StoreTabProps> = ({
  adjResetNonce = 0,
  onSheetPrefsChange,
}) => {
  return (
    <div className="pb-8">
      <ClosingDepotStockReport
        adjResetNonce={adjResetNonce}
        onSheetPrefsChange={onSheetPrefsChange}
      />
    </div>
  );
};
