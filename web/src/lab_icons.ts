// Bespoke crisp 14x14 SVG engineering icons for ASTRO Circuit Lab (zero emojis)

export type LabIconName =
  | "bolt"
  | "bom"
  | "camera"
  | "expand"
  | "collapse"
  | "undo"
  | "redo"
  | "play"
  | "stop"
  | "thermal"
  | "fault"
  | "rfid"
  | "rotate"
  | "copy"
  | "trash"
  | "sync"
  | "vcd"
  | "wire"
  | "snap"
  | "cpu"
  | "alert"
  | "check"
  | "meter"
  | "layout"
  | "step"
  | "scan"
  | "probe"
  | "note"
  | "netlist"
  | "clear"
  | "command"
  | "export"
  | "align"
  | "save"
  | "layers"
  | "scope"
  | "pinmap"
  | "wrench";

const ICON_PATHS: Record<LabIconName, string> = {
  bolt: `<path d="M8.2 1.5L3 8.2h4.1L6.2 12.5 11.5 5.8H7.4l.8-4.3z" fill="currentColor"/>`,
  bom: `<rect x="2.2" y="1.8" width="9.6" height="10.4" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4.6 5h4.8M4.6 7.5h4.8M4.6 10h3.2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>`,
  camera: `<path d="M2 4.5h2.2l1-1.5h3.6l1 1.5H12a1 1 0 0 1 1 1v5.2a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.25"/><circle cx="7" cy="8" r="2" fill="none" stroke="currentColor" stroke-width="1.25"/>`,
  expand: `<path d="M2 5.2V2h3.2M12 5.2V2H8.8M2 8.8V12h3.2M12 8.8V12H8.8" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>`,
  collapse: `<path d="M5.2 2v3.2H2M8.8 2v3.2H12M5.2 12V8.8H2M8.8 12V8.8H12" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>`,
  undo: `<path d="M4.5 5.2H9a3 3 0 1 1 0 6H6.2M4.5 5.2L6.8 3M4.5 5.2l2.3 2.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  redo: `<path d="M9.5 5.2H5a3 3 0 1 0 0 6h2.8M9.5 5.2L7.2 3M9.5 5.2L7.2 7.4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  play: `<path d="M3.5 2.4l8 4.6-8 4.6V2.4z" fill="currentColor"/>`,
  stop: `<rect x="3" y="3" width="8" height="8" rx="1.2" fill="currentColor"/>`,
  thermal: `<path d="M7 1.8a2 2 0 0 0-2 2v4.1a3 3 0 1 0 4 0V3.8a2 2 0 0 0-2-2z" fill="none" stroke="currentColor" stroke-width="1.25"/><circle cx="7" cy="10" r="1.4" fill="currentColor"/><path d="M7 5.5V9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>`,
  fault: `<path d="M7 2L1.5 11.8h11L7 2z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M7 5.6v2.8M7 10.1v.3" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>`,
  rfid: `<path d="M4.2 9.8a4 4 0 0 1 0-5.6M9.8 4.2a4 4 0 0 1 0 5.6M2.2 11.5a6.6 6.6 0 0 1 0-9M11.8 2.5a6.6 6.6 0 0 1 0 9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><circle cx="7" cy="7" r="1.3" fill="currentColor"/>`,
  rotate: `<path d="M11 7a4 4 0 1 1-1.2-2.8L11.5 5.8M11.5 2.5v3.3H8.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  copy: `<rect x="4.8" y="4.5" width="7" height="7.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.25"/><path d="M9.2 4.5V3a1 1 0 0 0-1-1H3.2a1 1 0 0 0-1 1v5.8a1 1 0 0 0 1 1h1.6" fill="none" stroke="currentColor" stroke-width="1.25"/>`,
  trash: `<path d="M2.5 4h9M5.2 4V2.5h3.6V4M4 4l.6 7.8h4.8L10 4" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>`,
  sync: `<path d="M2.5 6.2a4.6 4.6 0 0 1 8-2.4M11.5 7.8a4.6 4.6 0 0 1-8 2.4M10.8 2v2.2H8.6M3.2 12V9.8h2.2" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>`,
  vcd: `<path d="M1.5 10.5h2.4V4h2.8v6.5h2.6V4h3.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  wire: `<circle cx="3" cy="10.5" r="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="11" cy="3.5" r="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M4.5 10.5H7V3.5h2.5" fill="none" stroke="currentColor" stroke-width="1.3"/>`,
  snap: `<path d="M2 5h10M2 9h10M5 2v10M9 2v10" stroke="currentColor" stroke-width="1.15" opacity="0.85"/>`,
  cpu: `<rect x="4" y="4" width="6" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5.5 2v2M8.5 2v2M5.5 10v2M8.5 10v2M2 5.5h2M2 8.5h2M10 5.5h2M10 8.5h2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>`,
  alert: `<circle cx="7" cy="7" r="5.3" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M7 4.3v3.2M7 9.6v.4" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>`,
  check: `<path d="M2.5 7.2l3 3 6-6.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`,
  meter: `<path d="M2 10.5a5.2 5.2 0 0 1 10 0" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M7 10.5l2.6-3.8" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/><circle cx="7" cy="10.5" r="1.1" fill="currentColor"/>`,
  layout: `<rect x="1.8" y="2" width="3.6" height="4.2" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="1.8" y="7.8" width="3.6" height="4.2" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="8.6" y="2" width="3.6" height="4.2" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="8.6" y="7.8" width="3.6" height="4.2" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.2"/>`,
  step: `<path d="M2.5 2.8l5.5 4.2-5.5 4.2V2.8z" fill="currentColor"/><rect x="9.5" y="2.8" width="2" height="8.4" rx="0.6" fill="currentColor"/>`,
  scan: `<circle cx="6.3" cy="6.3" r="4" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M9.4 9.4L12.2 12.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M4.5 6.3h3.6" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>`,
  probe: `<path d="M2 12l4.2-4.2M6.2 7.8l4.5-4.5 1.3 1.3-4.5 4.5-1.3-1.3z" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>`,
  note: `<path d="M2.5 2h9v7.2L8.8 12H2.5V2z" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/><path d="M8.8 12V9.2h2.7" fill="none" stroke="currentColor" stroke-width="1.2"/>`,
  netlist: `<path d="M2 3.5h10M2 7h10M2 10.5h10M5.5 3.5v7M9.5 3.5v7" stroke="currentColor" stroke-width="1.15" stroke-linecap="round"/>`,
  clear: `<path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`,
  command: `<path d="M4.5 4.5a1.5 1.5 0 1 1 1.5-1.5v8a1.5 1.5 0 1 1-1.5-1.5h5a1.5 1.5 0 1 1-1.5 1.5V3a1.5 1.5 0 1 1 1.5 1.5h-5z" fill="none" stroke="currentColor" stroke-width="1.2"/>`,
  export: `<path d="M7 2.2v6.5M4.5 4.7L7 2.2l2.5 2.5M2.5 8.8v2.5h9V8.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  align: `<path d="M2.5 2v10M5 4h6.5v2H5zM5 8h4.5v2H5z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  save: `<path d="M2.5 2.2h7.3l1.7 1.7v7.9H2.5V2.2z" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/><rect x="4.6" y="2.2" width="4.4" height="3" fill="none" stroke="currentColor" stroke-width="1.1"/><rect x="4.4" y="7.8" width="5.2" height="4" fill="none" stroke="currentColor" stroke-width="1.1"/>`,
  layers: `<path d="M7 2L12.2 5 7 8 1.8 5 7 2zM1.8 7.6L7 10.6l5.2-3M1.8 10L7 13l5.2-3" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>`,
  scope: `<path d="M1.5 7.5c1.2-4.5 2.4-4.5 3.6 0s2.4 4.5 3.6 0 2.4-4.5 3.8 0" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>`,
  pinmap: `<rect x="3.5" y="2" width="7" height="10" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M1.5 4.2h2M1.5 7h2M1.5 9.8h2M10.5 4.2h2M10.5 7h2M10.5 9.8h2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>`,
  wrench: `<path d="M9.6 2.2a3.2 3.2 0 0 0-3.3 4.3L2.4 10.4a1.1 1.1 0 1 0 1.5 1.5l3.9-3.9a3.2 3.2 0 0 0 4.3-3.3l-1.7 1.7-1.7-1.7 1.7-1.7z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>`,
};

export function labIcon(name: LabIconName, size = 13): string {
  return `<svg class="wb-ic" width="${size}" height="${size}" viewBox="0 0 14 14" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
}
