import type { CSSProperties } from 'react';
import type { ItemStatus } from '../../lib/types';
import { PinShape, PIN_TIP } from '../../components/PinGlyph';

// Hex values, not CSS variables: SVG presentation attributes do not reliably accept var().
const C = {
  paper: '#FFFFFF',      // must match --color-paper; door and window openings are painted with it
  plan: '#9A9B9E',       // --color-plan
  planLight: '#B5B6B9',  // --color-plan-light
  planFaint: '#D5D6D8',  // --color-plan-faint
  label: '#8E8F92',      // --color-field
} as const;

// Literal family (not var()) so text still renders sans-serif when this SVG is used as an <img> data URL.
const SVG_FONT = '"Archivo Variable", Archivo, Arial, sans-serif';
const TEXT: CSSProperties = { fontFamily: SVG_FONT };
const TEXT_NARROW: CSSProperties = { fontFamily: SVG_FONT, fontStretch: '87.5%' };

/** Viewports into the same drawing. "core" keeps rooms B to E whole for narrow or tall boxes. */
const VIEWBOX = {
  full: '0 0 1600 1000',
  core: '430 20 840 900',
} as const;

export interface PlanPin {
  x: number; // plan units, 0 to 1600
  y: number; // plan units, 0 to 1000
  number: number;
  status: ItemStatus;
  overdue?: boolean;
}

/** Five sample pins for the sign-in screen. Positions sit inside rooms visible in both crops. */
export const SIGN_IN_PINS: PlanPin[] = [
  { x: 560, y: 530, number: 7, status: 'in_progress' },
  { x: 880, y: 420, number: 3, status: 'open' },
  { x: 1130, y: 250, number: 14, status: 'open', overdue: true },
  { x: 520, y: 820, number: 9, status: 'in_progress' },
  { x: 300, y: 250, number: 12, status: 'completed' }, // only visible in the "full" view
];

const PIN_SCALE = 1.5;

export function FloorPlan({
  view = 'full',
  viewBox,
  fit = 'meet',
  pins = [],
  animatePins = false,
  decorative = false,
  className,
}: {
  view?: keyof typeof VIEWBOX;
  viewBox?: string; // overrides `view`, used for varied mock thumbnails
  fit?: 'meet' | 'slice';
  pins?: PlanPin[];
  animatePins?: boolean;
  decorative?: boolean; // true = aria-hidden (thumbnails, duplicate responsive copies)
  className?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={viewBox ?? VIEWBOX[view]}
      preserveAspectRatio={`xMidYMid ${fit}`}
      className={className}
      {...(decorative
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': 'Sample floor plan of a building wing with punch item pins' })}
    >
      {/* Column grid lines */}
      <g stroke={C.planFaint} strokeWidth="1.5" strokeDasharray="14 8 3 8" fill="none">
        <line x1="160" y1="72" x2="160" y2="930"/>
        <line x1="460" y1="72" x2="460" y2="930"/>
        <line x1="740" y1="72" x2="740" y2="930"/>
        <line x1="1020" y1="72" x2="1020" y2="930"/>
        <line x1="1240" y1="72" x2="1240" y2="930"/>
        <line x1="1440" y1="72" x2="1440" y2="930"/>
        <line x1="82" y1="160" x2="1520" y2="160"/>
        <line x1="82" y1="480" x2="1520" y2="480"/>
        <line x1="82" y1="580" x2="1520" y2="580"/>
        <line x1="82" y1="880" x2="1520" y2="880"/>
      </g>
      {/* Grid bubbles */}
      <g fill={C.paper} stroke={C.plan} strokeWidth="2">
        <circle cx="160" cy="50" r="22"/><circle cx="460" cy="50" r="22"/><circle cx="740" cy="50" r="22"/>
        <circle cx="1020" cy="50" r="22"/><circle cx="1240" cy="50" r="22"/><circle cx="1440" cy="50" r="22"/>
        <circle cx="60" cy="160" r="22"/><circle cx="60" cy="480" r="22"/><circle cx="60" cy="580" r="22"/><circle cx="60" cy="880" r="22"/>
      </g>
      <g fill={C.label} fontSize="22" fontWeight="600" textAnchor="middle" dominantBaseline="central" style={TEXT}>
        <text x="160" y="51">A</text><text x="460" y="51">B</text><text x="740" y="51">C</text>
        <text x="1020" y="51">D</text><text x="1240" y="51">E</text><text x="1440" y="51">F</text>
        <text x="60" y="161">1</text><text x="60" y="481">2</text><text x="60" y="581">3</text><text x="60" y="881">4</text>
      </g>
      {/* Walls */}
      <g stroke={C.plan} fill="none" strokeLinecap="square">
        <rect x="160" y="160" width="1280" height="720" strokeWidth="12"/>
        <g strokeWidth="7">
          <line x1="160" y1="480" x2="1440" y2="480"/>
          <line x1="160" y1="580" x2="1440" y2="580"/>
          <line x1="460" y1="160" x2="460" y2="480"/>
          <line x1="740" y1="160" x2="740" y2="480"/>
          <line x1="1020" y1="160" x2="1020" y2="480"/>
          <line x1="1240" y1="160" x2="1240" y2="480"/>
          <line x1="420" y1="580" x2="420" y2="880"/>
          <line x1="680" y1="580" x2="680" y2="880"/>
          <line x1="860" y1="580" x2="860" y2="880"/>
          <line x1="1000" y1="580" x2="1000" y2="880"/>
        </g>
      </g>
      {/* Openings: paper-colored masks cut doors and windows out of the walls */}
      <g fill={C.paper}>
        <rect x="380" y="474" width="56" height="12"/><rect x="660" y="474" width="56" height="12"/>
        <rect x="940" y="474" width="56" height="12"/><rect x="1160" y="474" width="56" height="12"/>
        <rect x="1360" y="474" width="56" height="12"/>
        <rect x="340" y="574" width="56" height="12"/><rect x="600" y="574" width="56" height="12"/>
        <rect x="700" y="574" width="140" height="12"/><rect x="900" y="574" width="60" height="12"/>
        <rect x="1060" y="574" width="112" height="12"/>
        <rect x="1434" y="495" width="12" height="56"/>
      </g>
      {/* Windows */}
      <g fill={C.paper} stroke={C.planLight} strokeWidth="1.5">
        <rect x="220" y="154" width="180" height="12"/><rect x="520" y="154" width="160" height="12"/>
        <rect x="800" y="154" width="160" height="12"/><rect x="1280" y="154" width="120" height="12"/>
        <rect x="200" y="874" width="180" height="12"/><rect x="1060" y="874" width="140" height="12"/>
        <rect x="1260" y="874" width="140" height="12"/><rect x="154" y="220" width="12" height="200"/>
      </g>
      <g stroke={C.planLight} strokeWidth="1.5">
        <line x1="220" y1="160" x2="400" y2="160"/><line x1="520" y1="160" x2="680" y2="160"/>
        <line x1="800" y1="160" x2="960" y2="160"/><line x1="1280" y1="160" x2="1400" y2="160"/>
        <line x1="200" y1="880" x2="380" y2="880"/><line x1="1060" y1="880" x2="1200" y2="880"/>
        <line x1="1260" y1="880" x2="1400" y2="880"/><line x1="160" y1="220" x2="160" y2="420"/>
      </g>
      {/* Door leaves and swings */}
      <g stroke={C.plan} strokeWidth="2" fill="none">
        <line x1="380" y1="480" x2="380" y2="424"/><path d="M380 424 A56 56 0 0 1 436 480" strokeDasharray="4 5"/>
        <line x1="660" y1="480" x2="660" y2="424"/><path d="M660 424 A56 56 0 0 1 716 480" strokeDasharray="4 5"/>
        <line x1="940" y1="480" x2="940" y2="424"/><path d="M940 424 A56 56 0 0 1 996 480" strokeDasharray="4 5"/>
        <line x1="1160" y1="480" x2="1160" y2="424"/><path d="M1160 424 A56 56 0 0 1 1216 480" strokeDasharray="4 5"/>
        <line x1="1360" y1="480" x2="1360" y2="424"/><path d="M1360 424 A56 56 0 0 1 1416 480" strokeDasharray="4 5"/>
        <line x1="340" y1="580" x2="340" y2="636"/><path d="M340 636 A56 56 0 0 0 396 580" strokeDasharray="4 5"/>
        <line x1="600" y1="580" x2="600" y2="636"/><path d="M600 636 A56 56 0 0 0 656 580" strokeDasharray="4 5"/>
        <line x1="1060" y1="580" x2="1060" y2="636"/><path d="M1060 636 A56 56 0 0 0 1116 580" strokeDasharray="4 5"/>
        <line x1="1172" y1="580" x2="1172" y2="636"/><path d="M1172 636 A56 56 0 0 1 1116 580" strokeDasharray="4 5"/>
        <line x1="1440" y1="495" x2="1496" y2="495"/><path d="M1496 495 A56 56 0 0 1 1440 551" strokeDasharray="4 5"/>
      </g>
      {/* Stair */}
      <g stroke={C.planLight} strokeWidth="1.5">
        <line x1="684" y1="620" x2="856" y2="620"/><line x1="684" y1="642" x2="856" y2="642"/>
        <line x1="684" y1="664" x2="856" y2="664"/><line x1="684" y1="686" x2="856" y2="686"/>
        <line x1="684" y1="708" x2="856" y2="708"/><line x1="684" y1="730" x2="856" y2="730"/>
        <line x1="684" y1="752" x2="856" y2="752"/><line x1="684" y1="774" x2="856" y2="774"/>
        <line x1="684" y1="796" x2="856" y2="796"/><line x1="684" y1="818" x2="856" y2="818"/>
        <line x1="684" y1="840" x2="856" y2="840"/>
      </g>
      <g stroke={C.plan} strokeWidth="2" fill="none">
        <polyline points="770,856 770,612"/><polyline points="758,628 770,612 782,628"/>
      </g>
      {/* Elevator */}
      <g stroke={C.planLight} strokeWidth="1.5" fill="none">
        <rect x="880" y="610" width="100" height="120"/><line x1="880" y1="610" x2="980" y2="730"/><line x1="980" y1="610" x2="880" y2="730"/>
      </g>
      {/* Room labels */}
      <g fill={C.label} textAnchor="middle" style={TEXT_NARROW}>
        <g fontSize="26" fontWeight="600">
          <text x="310" y="312">ENG 101</text><text x="600" y="312">ENG 103</text><text x="880" y="312">ENG 104</text>
          <text x="1130" y="312">ENG 105</text><text x="1340" y="312">ENG 107</text>
          <text x="290" y="722">ENG 102</text><text x="550" y="722">ENG 106</text><text x="1130" y="722">ENG 108</text>
          <text x="800" y="536">Corridor 100</text>
        </g>
        <g fontSize="20" fontWeight="400">
          <text x="310" y="340">Teaching lab</text><text x="600" y="340">Office</text><text x="880" y="340">Wet lab</text>
          <text x="1130" y="340">Restroom</text><text x="1340" y="340">Storage</text>
          <text x="290" y="750">Seminar</text><text x="550" y="750">Mechanical</text><text x="1130" y="750">Instrument lab</text>
          <text x="930" y="770">Elev.</text>
        </g>
      </g>
      {/* North arrow and graphic scale */}
      <g transform="translate(1540 930)" stroke={C.plan} strokeWidth="2" fill="none">
        <circle r="24"/><path d="M0 -18 L9 12 L0 5 L-9 12 Z" fill={C.plan} stroke="none"/>
      </g>
      <g transform="translate(160 950)">
        <rect x="0" y="0" width="60" height="10" fill={C.plan}/><rect x="60" y="0" width="60" height="10" fill={C.paper} stroke={C.plan} strokeWidth="1.5"/>
        <rect x="120" y="0" width="120" height="10" fill={C.plan}/>
        <g fill={C.label} fontSize="18" textAnchor="middle" style={TEXT}>
          <text x="0" y="34">0</text><text x="120" y="34">10</text><text x="240" y="34">20 ft</text>
        </g>
      </g>
      {/* Pins: tip of each pin sits exactly on (x, y) */}
      {pins.map((p, i) => (
        <g key={p.number} transform={`translate(${p.x - PIN_TIP.x * PIN_SCALE} ${p.y - PIN_TIP.y * PIN_SCALE}) scale(${PIN_SCALE})`}>
          <g
            className={animatePins ? 'animate-pin-drop origin-bottom [transform-box:fill-box]' : undefined}
            style={animatePins ? { animationDelay: `${250 + i * 110}ms` } : undefined}
          >
            <PinShape number={p.number} status={p.status} overdue={p.overdue} />
          </g>
        </g>
      ))}
    </svg>
  );
}
