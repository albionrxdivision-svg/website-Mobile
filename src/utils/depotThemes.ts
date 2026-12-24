export interface DepotVisualTheme {
  id: string;
  /** Clean flat colored text for depot titles */
  titleTextClass: string;
  /** Crisp bordered card container for each depot block on Dashboard */
  groupBorderClass: string;
  /** Soft tinted header strip matching depot color */
  headerBgClass: string;
  /** Clean flat tinted surface + crisp border for depot KPI cards */
  cardClass: string;
  /** Highlighted card state when this depot is selected */
  cardSelectedClass: string;
  /** Table row background + hover in Depot Wise Reports */
  tableRowClass: string;
  /** Opaque sticky left/right cell background + hover matching tableRowClass */
  stickyCellClass: string;
  /** Accent text color for percent & labels */
  accentTextClass: string;
  dotClass: string;
}

export const DEPOT_VISUAL_THEMES: DepotVisualTheme[] = [
  {
    id: 'sky',
    titleTextClass: 'text-black',
    groupBorderClass: 'border-2 border-sky-400 bg-white',
    headerBgClass: 'bg-sky-100/90 border-b border-sky-300',
    cardClass: 'border border-sky-300 bg-sky-50',
    cardSelectedClass: 'border-2 border-sky-600 bg-sky-100',
    tableRowClass: 'bg-sky-50/70 hover:bg-sky-100/80',
    stickyCellClass: 'bg-[#F0F9FF] group-hover:bg-[#E0F2FE]',
    accentTextClass: 'text-black',
    dotClass: 'bg-sky-600',
  },
  {
    id: 'emerald',
    titleTextClass: 'text-black',
    groupBorderClass: 'border-2 border-emerald-400 bg-white',
    headerBgClass: 'bg-emerald-100/90 border-b border-emerald-300',
    cardClass: 'border border-emerald-300 bg-emerald-50',
    cardSelectedClass: 'border-2 border-emerald-600 bg-emerald-100',
    tableRowClass: 'bg-emerald-50/70 hover:bg-emerald-100/80',
    stickyCellClass: 'bg-[#ECFDF5] group-hover:bg-[#D1FAE5]',
    accentTextClass: 'text-black',
    dotClass: 'bg-emerald-600',
  },
  {
    id: 'amber',
    titleTextClass: 'text-black',
    groupBorderClass: 'border-2 border-amber-400 bg-white',
    headerBgClass: 'bg-amber-100/90 border-b border-amber-300',
    cardClass: 'border border-amber-300 bg-amber-50',
    cardSelectedClass: 'border-2 border-amber-600 bg-amber-100',
    tableRowClass: 'bg-amber-50/70 hover:bg-amber-100/80',
    stickyCellClass: 'bg-[#FFFBEB] group-hover:bg-[#FEF3C7]',
    accentTextClass: 'text-black',
    dotClass: 'bg-amber-600',
  },
  {
    id: 'violet',
    titleTextClass: 'text-black',
    groupBorderClass: 'border-2 border-violet-400 bg-white',
    headerBgClass: 'bg-violet-100/90 border-b border-violet-300',
    cardClass: 'border border-violet-300 bg-violet-50',
    cardSelectedClass: 'border-2 border-violet-600 bg-violet-100',
    tableRowClass: 'bg-violet-50/70 hover:bg-violet-100/80',
    stickyCellClass: 'bg-[#F5F3FF] group-hover:bg-[#EDE9FE]',
    accentTextClass: 'text-black',
    dotClass: 'bg-violet-600',
  },
  {
    id: 'rose',
    titleTextClass: 'text-black',
    groupBorderClass: 'border-2 border-rose-400 bg-white',
    headerBgClass: 'bg-rose-100/90 border-b border-rose-300',
    cardClass: 'border border-rose-300 bg-rose-50',
    cardSelectedClass: 'border-2 border-rose-600 bg-rose-100',
    tableRowClass: 'bg-rose-50/70 hover:bg-rose-100/80',
    stickyCellClass: 'bg-[#FFF1F2] group-hover:bg-[#FFE4E6]',
    accentTextClass: 'text-black',
    dotClass: 'bg-rose-600',
  },
  {
    id: 'blue',
    titleTextClass: 'text-black',
    groupBorderClass: 'border-2 border-blue-400 bg-white',
    headerBgClass: 'bg-blue-100/90 border-b border-blue-300',
    cardClass: 'border border-blue-300 bg-blue-50',
    cardSelectedClass: 'border-2 border-blue-600 bg-blue-100',
    tableRowClass: 'bg-blue-50/70 hover:bg-blue-100/80',
    stickyCellClass: 'bg-[#EFF6FF] group-hover:bg-[#DBEAFE]',
    accentTextClass: 'text-black',
    dotClass: 'bg-blue-600',
  },
  {
    id: 'orange',
    titleTextClass: 'text-black',
    groupBorderClass: 'border-2 border-orange-400 bg-white',
    headerBgClass: 'bg-orange-100/90 border-b border-orange-300',
    cardClass: 'border border-orange-300 bg-orange-50',
    cardSelectedClass: 'border-2 border-orange-600 bg-orange-100',
    tableRowClass: 'bg-orange-50/70 hover:bg-orange-100/80',
    stickyCellClass: 'bg-[#FFF7ED] group-hover:bg-[#FFEDD5]',
    accentTextClass: 'text-black',
    dotClass: 'bg-orange-600',
  },
  {
    id: 'fuchsia',
    titleTextClass: 'text-black',
    groupBorderClass: 'border-2 border-fuchsia-400 bg-white',
    headerBgClass: 'bg-fuchsia-100/90 border-b border-fuchsia-300',
    cardClass: 'border border-fuchsia-300 bg-fuchsia-50',
    cardSelectedClass: 'border-2 border-fuchsia-600 bg-fuchsia-100',
    tableRowClass: 'bg-fuchsia-50/70 hover:bg-fuchsia-100/80',
    stickyCellClass: 'bg-[#FDF4FF] group-hover:bg-[#FAE8FF]',
    accentTextClass: 'text-black',
    dotClass: 'bg-fuchsia-600',
  },
];

function hashString(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) >>> 0;
  }
  return h;
}

/**
 * Returns a consistent DepotVisualTheme. Passing `indexHint` from a rendered
 * depot list guarantees adjacent depots never share the same color.
 */
export function getDepotVisualTheme(depotKey: string, indexHint?: number): DepotVisualTheme {
  const normalizedKey = (depotKey || 'depot').toLowerCase();
  if (normalizedKey.includes('gaibandha')) {
    const fuchsiaTheme = DEPOT_VISUAL_THEMES.find((t) => t.id === 'fuchsia');
    if (fuchsiaTheme) return fuchsiaTheme;
  }
  const idx =
    typeof indexHint === 'number' && indexHint >= 0
      ? indexHint % DEPOT_VISUAL_THEMES.length
      : hashString(normalizedKey) % DEPOT_VISUAL_THEMES.length;
  return DEPOT_VISUAL_THEMES[idx];
}
