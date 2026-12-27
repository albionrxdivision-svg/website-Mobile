import React, { useState } from 'react';
import { Member, StockSubPage } from '../types/depot';
import {
  ClosingDepotStockReport,
  getDefaultClosingMonthKey,
} from './ClosingDepotStockReport';
import { StockMonthlyFieldReport } from './StockMonthlyFieldReport';
import { ProductPriceListReport } from './ProductPriceListReport';

interface StoreTabProps {
  members?: Member[];
  selectedSubPage?: StockSubPage;
  adjResetNonce?: number;
  onSheetPrefsChange?: () => void;
  onRequireAdminReset?: (
    title: string,
    description: string,
    execute: () => Promise<void>
  ) => Promise<boolean>;
}

export const StoreTab: React.FC<StoreTabProps> = ({
  selectedSubPage = 'closing_stock',
  adjResetNonce = 0,
  onSheetPrefsChange,
  onRequireAdminReset,
}) => {
  const [stockMonthKey, setStockMonthKey] = useState<string>(() => getDefaultClosingMonthKey());
  const [stockDataVersion, setStockDataVersion] = useState<number>(0);

  const handleStockDataChange = () => {
    setStockDataVersion((v) => v + 1);
  };

  return (
    <div className="flex-1 flex flex-col">
      {selectedSubPage === 'closing_stock' ? (
        <ClosingDepotStockReport
          adjResetNonce={adjResetNonce}
          onSheetPrefsChange={onSheetPrefsChange}
          monthKey={stockMonthKey}
          onChangeMonthKey={setStockMonthKey}
          dataVersion={stockDataVersion}
          onRequireAdminReset={onRequireAdminReset}
        />
      ) : selectedSubPage === 'product_price' ? (
        <ProductPriceListReport adjResetNonce={adjResetNonce} />
      ) : (
        <StockMonthlyFieldReport
          subPage={selectedSubPage}
          adjResetNonce={adjResetNonce}
          onSheetPrefsChange={onSheetPrefsChange}
          monthKey={stockMonthKey}
          onChangeMonthKey={setStockMonthKey}
          onStockDataChange={handleStockDataChange}
          onRequireAdminReset={onRequireAdminReset}
        />
      )}
    </div>
  );
};
