export interface DepotVisualTheme {
  id: string;
  /** Clean flat colored text for depot titles (no 3D bevel/shadow) */
  titleTextClass: string;
  /** Clean flat tinted surface + border for depot KPI cards */
  cardClass: string;
  /** Highlighted card state when this depot is selected */
  cardSelectedClass: string;
  /** Table row background + hover in Depot Wise Reports */
  tableRowClass: string;
  /** Accent text color for percent & labels */
  accentTextClass: string;
  dotClass: string;
}

export const DEPOT_VISUAL_THEMES: DepotVisualTheme[] = [
  {
    id: 'cyan',
    titleTextClass: 'text-cyan-300',
    cardClass: 'border border-cyan-400/40 bg-[#0C2236]',
    cardSelectedClass: 'border border-cyan-300 bg-[#112F4A]',
    tableRowClass: 'bg-cyan-500/[0.07] hover:bg-cyan-500/[0.14]',
    accentTextClass: 'text-cyan-300',
    dotClass: 'bg-cyan-400',
  },
  {
    id: 'emerald',
    titleTextClass: 'text-emerald-300',
    cardClass: 'border border-emerald-400/40 bg-[#0A251F]',
    cardSelectedClass: 'border border-emerald-300 bg-[#0E332B]',
    tableRowClass: 'bg-emerald-500/[0.07] hover:bg-emerald-500/[0.14]',
    accentTextClass: 'text-emerald-300',
    dotClass: 'bg-emerald-400',
  },
  {
    id: 'amber',
    titleTextClass: 'text-amber-300',
    cardClass: 'border border-amber-400/40 bg-[#231D0D]',
    cardSelectedClass: 'border border-amber-300 bg-[#312811]',
    tableRowClass: 'bg-amber-500/[0.07] hover:bg-amber-500/[0.14]',
    accentTextClass: 'text-amber-300',
    dotClass: 'bg-amber-400',
  },
  {
    id: 'violet',
    titleTextClass: 'text-violet-300',
    cardClass: 'border border-violet-400/40 bg-[#1B1534]',
    cardSelectedClass: 'border border-violet-300 bg-[#251D47]',
    tableRowClass: 'bg-violet-500/[0.08] hover:bg-violet-500/[0.15]',
    accentTextClass: 'text-violet-300',
    dotClass: 'bg-violet-400',
  },
  {
    id: 'rose',
    titleTextClass: 'text-rose-300',
    cardClass: 'border border-rose-400/40 bg-[#29121F]',
    cardSelectedClass: 'border border-rose-300 bg-[#38172A]',
    tableRowClass: 'bg-rose-500/[0.08] hover:bg-rose-500/[0.15]',
    accentTextClass: 'text-rose-300',
    dotClass: 'bg-rose-400',
  },
  {
    id: 'blue',
    titleTextClass: 'text-blue-300',
    cardClass: 'border border-blue-400/40 bg-[#101F3E]',
    cardSelectedClass: 'border border-blue-300 bg-[#162B54]',
    tableRowClass: 'bg-blue-500/[0.08] hover:bg-blue-500/[0.15]',
    accentTextClass: 'text-blue-300',
    dotClass: 'bg-blue-400',
  },
  {
    id: 'orange',
    titleTextClass: 'text-orange-300',
    cardClass: 'border border-orange-400/40 bg-[#27170E]',
    cardSelectedClass: 'border border-orange-300 bg-[#361F12]',
    tableRowClass: 'bg-orange-500/[0.08] hover:bg-orange-500/[0.15]',
    accentTextClass: 'text-orange-300',
    dotClass: 'bg-orange-400',
  },
  {
    id: 'fuchsia',
    titleTextClass: 'text-fuchsia-300',
    cardClass: 'border border-fuchsia-400/40 bg-[#24122D]',
    cardSelectedClass: 'border border-fuchsia-300 bg-[#32183E]',
    tableRowClass: 'bg-fuchsia-500/[0.08] hover:bg-fuchsia-500/[0.15]',
    accentTextClass: 'text-fuchsia-300',
    dotClass: 'bg-fuchsia-400',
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
  const idx =
    typeof indexHint === 'number' && indexHint >= 0
      ? indexHint % DEPOT_VISUAL_THEMES.length
      : hashString((depotKey || 'depot').toLowerCase()) % DEPOT_VISUAL_THEMES.length;
  return DEPOT_VISUAL_THEMES[idx];
}
