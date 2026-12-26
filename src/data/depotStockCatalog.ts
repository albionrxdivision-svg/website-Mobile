export interface DepotStockProduct {
  sl: number;
  name: string;
  code: string;
  packSize: string;
}

export interface DepotStockRowValues {
  valueTpVat: number;
  openingStock: number;
  factoryToDepot: number;
  marketReturns: number;
  depotReceived: number;
  sales: number;
  damageExpiry: number;
  depotTransfer: number;
  sample: number;
  softwareStock: number;
  physical: number;
  physicalDamageExpiry: number;
  physicalOthers: number;
}

export const EMPTY_STOCK_ROW_VALUES: DepotStockRowValues = {
  valueTpVat: 0,
  openingStock: 0,
  factoryToDepot: 0,
  marketReturns: 0,
  depotReceived: 0,
  sales: 0,
  damageExpiry: 0,
  depotTransfer: 0,
  sample: 0,
  softwareStock: 0,
  physical: 0,
  physicalDamageExpiry: 0,
  physicalOthers: 0,
};

export const INITIAL_DEC26_RANGPUR_ROWS: Record<string, Partial<DepotStockRowValues>> = {
  '1': {
    valueTpVat: 176.02,
    openingStock: 20,
    factoryToDepot: 10,
    marketReturns: 5,
    depotReceived: 5,
    sales: 20,
    damageExpiry: 5,
    depotTransfer: 5,
    sample: 0,
    softwareStock: 10,
    physical: 8,
    physicalDamageExpiry: 2,
    physicalOthers: 0,
  },
};

export const DEPOT_STOCK_PRODUCTS: DepotStockProduct[] = [
  { sl: 1, name: 'Action XR 665mg Tablet 10x10', code: 'RXTB01', packSize: "10x10'" },
  { sl: 2, name: 'Alvit B Gold Capsule 10x6', code: 'RXCP02', packSize: "10x6's" },
  { sl: 3, name: 'Albizox Suspension 60ml', code: 'RXOL01', packSize: '60 ml' },
  { sl: 4, name: 'AL-D3 20000 Capsule 1x10', code: 'RXCP09', packSize: "1x10's" },
  { sl: 5, name: 'AL-D3 40000 Capsule 1x10', code: 'RXCP10', packSize: "1x10's" },
  { sl: 6, name: 'Alprazol-0.25 Tablet 3x10', code: 'RXTB04', packSize: "3x10's" },
  { sl: 7, name: "Alvit Gold Tablet 30's pot", code: 'RXTB29', packSize: "30's" },
  { sl: 8, name: 'Alvit-Z Syrup 100ml', code: 'RXOL02', packSize: '100' },
  { sl: 9, name: 'Alvit-Z Syrup 200ml', code: 'RXOL12', packSize: '200' },
  { sl: 10, name: 'Azithron 500 Capsule 2x6', code: 'RXCP04', packSize: "2x6's" },
  { sl: 11, name: 'Azithron Suspension 35ml', code: 'RXOL03', packSize: '35 ml' },
  { sl: 12, name: "Calfast DX Tablet 15's", code: 'RXTB10', packSize: "15's" },
  { sl: 13, name: 'Cefuxim 250 Tablet 4x4', code: 'RXTB11', packSize: "4x4's" },
  { sl: 14, name: 'Cefuxim 500 Tablet 2x4', code: 'RXTB12', packSize: "2x4's" },
  { sl: 15, name: 'Cefuxim-CV 250 Tablet 2x7', code: 'RXTB34', packSize: '2x7' },
  { sl: 16, name: 'Cefuxim-CV 500 Tablet 2x7', code: 'RXTB35', packSize: '2x7' },
  { sl: 17, name: 'Corafast-D Tablet 5x10', code: 'RXTB33', packSize: "5x10's" },
  { sl: 18, name: 'Desofast Syrup 60ml', code: 'RXOL13', packSize: '60ml' },
  { sl: 19, name: 'Dipan 0.5 Tablet 10x10', code: 'RXTB31', packSize: '10x10' },
  { sl: 20, name: 'Dipan 2 Tablet 5x10', code: 'RXTB32', packSize: "5x10's" },
  { sl: 21, name: 'Domp Suspension 60ml', code: 'RXOL05', packSize: '60 ml' },
  { sl: 22, name: 'Dylin Suspension 60ml', code: 'RXOL06', packSize: '60 ml' },
  { sl: 23, name: 'Esofour 20 Tablet 5x14', code: 'RXTB16', packSize: '5x14' },
  { sl: 24, name: 'Esofour 40 Tablet 5x14', code: 'RXTB17', packSize: "5x14's" },
  { sl: 25, name: 'Fexoril Suspension 50ml', code: 'RXOL07', packSize: '50 ml' },
  { sl: 26, name: "Forticef 1g IV Injection (1x1's)", code: 'RXIN01', packSize: "1x1's" },
  { sl: 27, name: 'Ketomax Syrup 100ml', code: 'RXOL15', packSize: '100ml' },
  { sl: 28, name: 'Ketomax Tablet 10x10', code: 'RXTB37', packSize: "10x10'" },
  { sl: 29, name: 'Lorafast Suspension 60ml', code: 'RXOL08', packSize: '60 ml' },
  { sl: 30, name: 'Micason HC Cream 10g', code: 'RXTP06', packSize: '10gm' },
  { sl: 31, name: 'Mydlam 7.5 Tablet 3X10', code: 'RXTB23', packSize: "3x10's" },
  { sl: 32, name: 'Oralyte 1X20', code: 'RXPW01', packSize: "20's" },
  { sl: 33, name: 'Para-Al Suspension 60ml', code: 'RXOL14', packSize: '60 ml' },
  { sl: 34, name: 'Pelsone Cream 10g (12x1)', code: 'RXTP05', packSize: "1's" },
  { sl: 35, name: 'Rabefour-20 Capsule 5x10', code: 'RXCP06', packSize: "5x10's" },
  { sl: 36, name: 'Relnac 1% Gel 20g', code: 'RXTP04', packSize: '20gm' },
  { sl: 37, name: 'Tanpot 50 Plus Tablet 5x10', code: 'RXTB25', packSize: "5x10's" },
  { sl: 38, name: 'Veelac Syrup 100ml', code: 'RXOL10', packSize: '100' },
  { sl: 39, name: 'Zeprox Suspension 60ml', code: 'RXOL11', packSize: '60 ml' },
  { sl: 40, name: 'Zival tablet', code: 'RXTB41', packSize: "10x10'" },
  { sl: 41, name: 'Viscoryl Syrup', code: 'RXOL18', packSize: '100' },
  { sl: 42, name: 'Povimax 1% mouthwash gargle', code: 'RXOL17', packSize: '100' },
  { sl: 43, name: 'Alvit C syrup', code: 'RXOL16', packSize: '100' },
  { sl: 44, name: 'Povimax 10% antiseptic', code: 'RXOL19', packSize: '100ml' },
  { sl: 45, name: 'Cetrilon 112ml Antiseptic', code: 'RXOL20', packSize: '112ml' },
  { sl: 46, name: 'Azithron Suspension 50ml', code: 'RXOL23', packSize: '50ml' },
  { sl: 47, name: 'Hand Cleaner 50ml', code: 'RXOL25', packSize: '50ml' },
  { sl: 48, name: 'Hand Cleaner 250ml', code: 'RXOL27', packSize: '250ml' },
  { sl: 49, name: 'Povimax 10 % 15ml', code: 'RXOL24', packSize: '15ml' },
  { sl: 50, name: 'Cetrilon 1lit', code: 'RXOL29', packSize: '1lit' },
  { sl: 51, name: 'Olme-20 Tablet', code: 'RXC001', packSize: '3x10' },
  { sl: 52, name: 'Olme H20 Tablet', code: 'RXC003', packSize: '3x10' },
  { sl: 53, name: 'Olme AM Tablet', code: 'RXC004', packSize: '3x10' },
  { sl: 54, name: 'Pregabid 25 Capsule', code: 'RXC011', packSize: "5x10's" },
  { sl: 55, name: 'Pregabid 50 Capsule', code: 'RXC012', packSize: "3x10's" },
  { sl: 56, name: 'Pregabid 75 Capsule', code: 'RXC013', packSize: "3x10's" },
  { sl: 57, name: 'Isolol 2.5 (5x10)', code: 'RXC005', packSize: '5x10' },
  { sl: 58, name: 'Isolol 5', code: 'RXC006', packSize: '5x10' },
  { sl: 59, name: 'Rozavas 5', code: 'RXC014', packSize: "5x10's" },
  { sl: 60, name: 'Rozavas 10', code: 'RXC015', packSize: '5x10' },
  { sl: 61, name: 'Alvit Gold 5x6 Tablets', code: 'RXTB45', packSize: '5x6' },
  { sl: 62, name: "Alvit Gold15's pot", code: 'RXTP46', packSize: "15's" },
  { sl: 63, name: 'Mytil syrup', code: 'RXOL30', packSize: '100ml' },
  { sl: 64, name: 'Livacor 300', code: 'RXTB46', packSize: '3x10' },
  { sl: 65, name: 'Corafast-DX Tablet 4x10', code: 'RXTB48', packSize: '4x10' },
  { sl: 66, name: 'Micason Oral Gel 10g', code: 'RXTP07', packSize: '10g' },
  { sl: 67, name: 'Alfol CI Capsule 6x10', code: 'RXCP11', packSize: '6x10' },
  { sl: 68, name: 'Osteonil 150mg Tablet', code: 'RXTB59', packSize: '1x1' },
  { sl: 69, name: 'Monkon 4 Tablet', code: 'RXTB53', packSize: "3x10's" },
  { sl: 70, name: 'GASTRO DS 200ml', code: 'RXOL32', packSize: '200ml' },
  { sl: 71, name: 'Naprofast 500mg Tablet', code: 'RXTB52', packSize: '3x10' },
  { sl: 72, name: 'Esofour MUPS 20 Tablet', code: 'RXTB51', packSize: '5x10' },
  { sl: 73, name: 'MimoxClav 625', code: 'RXTB60', packSize: '6x4' },
  { sl: 74, name: 'Bilergy', code: 'RXTB62', packSize: '3x10' },
  { sl: 75, name: "Corafast DX 15's", code: 'RXTB06', packSize: "15's" },
  { sl: 76, name: "Corafast DX 30's", code: 'RXTB02', packSize: "30's" },
  { sl: 77, name: "Calfast DX 30's", code: 'RXTB07', packSize: "30's" },
  { sl: 78, name: 'Sertlin 25 mg Tablet', code: 'RXTB56', packSize: "5x10's" },
  { sl: 79, name: 'Sertlin 50 mg Tablet', code: 'RXTB57', packSize: "5x10's" },
  { sl: 80, name: 'Sertlin 100 mg Tablet', code: 'RXTB58', packSize: "3x10's" },
  { sl: 81, name: 'Telsar 40 mg Tablet', code: 'RXC019', packSize: "3x10's" },
  { sl: 82, name: 'Telsar 80 mg Tablet', code: 'RXC020', packSize: "3x10's" },
  { sl: 83, name: 'Telsar AM 40/5 mg Tablet', code: 'RXC021', packSize: "3x10's" },
  { sl: 84, name: 'Telsar AM 80/5 mg Tablet', code: 'RXC022', packSize: "3x10's" },
  { sl: 85, name: 'Monkon 2x15', code: 'RXTB85', packSize: '2x15' },
  { sl: 86, name: 'Cosgen-3 200 mg Capsule', code: 'ASPL001', packSize: "2x6's" },
  { sl: 87, name: 'Cosgen-3 400 mg Capsule 1x6', code: 'ASPL003', packSize: "1x6's" },
  { sl: 88, name: 'Cosgen-3 PFS 50 ml', code: 'ASPL002', packSize: '50 ml' },
  { sl: 89, name: 'Hervas 100ml', code: 'AHOL00', packSize: '100' },
  { sl: 90, name: 'Omefour Mups 20', code: 'RXTB61', packSize: "5x10's" },
  { sl: 91, name: 'Flunxit 10 mg tablet', code: 'ASPL005', packSize: "10x15'" },
  { sl: 92, name: 'Alpa Extra', code: 'ASPL006', packSize: "10x10'" },
  { sl: 93, name: "COSB-126 30's", code: 'ASPL004', packSize: '30,s' },
  { sl: 94, name: 'Dermafast N cream 20 gm', code: 'RXTP08', packSize: '20 gm' },
  { sl: 95, name: 'Sariton (Tolfenamic Acid)', code: 'ASPL007', packSize: '3x10' },
  { sl: 96, name: 'Hervas 200ml', code: 'AHOL00', packSize: '200' },
  { sl: 97, name: 'Allerfen 120 Tablet 5x10', code: 'ASPL008', packSize: "5x10's" },
  { sl: 98, name: 'Allerfen 180 Tablet 2x10', code: 'ASPL009', packSize: "2x10's" },
  { sl: 99, name: 'COSB-126 3x10', code: 'ASPL010', packSize: '3x10' },
];
