import React, { useState } from 'react';
import { Member, StockSubPage } from '../types/depot';
import {
  ClosingDepotStockReport,
  getDefaultClosingMonthKey,
} from './ClosingDepotStockReport';
import { StockMonthlyFieldReport } from './StockMonthlyFieldReport';

interface StoreTabProps {
  members?: Member[];
  selectedSubPage?: StockSubPage;
  adjResetNonce?: number;
  onSheetPrefsChange?: () => void;
}

export const StoreTab: React.FC<StoreTabProps> = ({
  selectedSubPage = 'closing_stock',
  adjResetNonce = 0,
  onSheetPrefsChange,
}) => {
  const [stockMonthKey, setStockMonthKey] = useState<string>(() => getDefaultClosingMonthKey());
  const [stockDataVersion, setStockDataVersion] = useState<number>(0);

  const handleStockDataChange = () => {
    setStockDataVersion((v) => v + 1);
  };

  return (
    <div className="pb-8">
      {selectedSubPage === 'closing_stock' ? (
        <ClosingDepotStockReport
          adjResetNonce={adjResetNonce}
          onSheetPrefsChange={onSheetPrefsChange}
          monthKey={stockMonthKey}
          onChangeMonthKey={setStockMonthKey}
          dataVersion={stockDataVersion}
        />
      ) : (
        <StockMonthlyFieldReport
          subPage={selectedSubPage}
          adjResetNonce={adjResetNonce}
          onSheetPrefsChange={onSheetPrefsChange}
          monthKey={stockMonthKey}
          onChangeMonthKey={setStockMonthKey}
          onStockDataChange={handleStockDataChange}
        />
      )}
    </div>
  );
};
