export interface SegmentColor {
  solid: string;
  soft: string;
  border: string;
  text: string;
  ribbon: string;
  name: string;
}

/**
 * Accessible, distinct segment colors for the page workspace. Colors are
 * assigned by document index so they remain consistent across views.
 */
export const SEGMENT_COLORS: SegmentColor[] = [
  {
    solid: "#0f766e",
    soft: "#e0f2ef",
    border: "#8fcac2",
    text: "#0a5c55",
    ribbon: "#0f766e",
    name: "Teal",
  },
  {
    solid: "#2563eb",
    soft: "#e7efff",
    border: "#a8c1f7",
    text: "#1d4fbb",
    ribbon: "#2563eb",
    name: "Blue",
  },
  {
    solid: "#7c3aed",
    soft: "#f0e9ff",
    border: "#c7b1f5",
    text: "#652bc5",
    ribbon: "#7c3aed",
    name: "Violet",
  },
  {
    solid: "#b45309",
    soft: "#fdf0dd",
    border: "#eac28b",
    text: "#934506",
    ribbon: "#b45309",
    name: "Amber",
  },
  {
    solid: "#be123c",
    soft: "#ffe8ed",
    border: "#f0a3b5",
    text: "#a10e32",
    ribbon: "#be123c",
    name: "Rose",
  },
  {
    solid: "#047857",
    soft: "#e3f7ee",
    border: "#94d4bb",
    text: "#036349",
    ribbon: "#047857",
    name: "Emerald",
  },
  {
    solid: "#c2410c",
    soft: "#ffede3",
    border: "#f0b391",
    text: "#a23609",
    ribbon: "#c2410c",
    name: "Orange",
  },
  {
    solid: "#0e7490",
    soft: "#e3f4f8",
    border: "#94c9d6",
    text: "#0b6077",
    ribbon: "#0e7490",
    name: "Cyan",
  },
  {
    solid: "#4338ca",
    soft: "#ebe9ff",
    border: "#aaa3ef",
    text: "#382eaa",
    ribbon: "#4338ca",
    name: "Indigo",
  },
  {
    solid: "#4d7c0f",
    soft: "#eef6dc",
    border: "#b6d47e",
    text: "#3f670c",
    ribbon: "#4d7c0f",
    name: "Lime",
  },
];

/**
 * Reserved solely for selection affordances (mat fill, selected border,
 * selector check, count badge). Deliberately a desaturated steel blue that
 * appears in no segment palette entry, so selection never reads as a
 * subdocument color.
 */
export const SELECTION_COLOR = "#3d6ea5";

export const MISSING_COLOR = "#ddd6c7";
export const EXCLUDED_COLOR = "#b3aa98";
export const DANGER_COLOR = "#b42318";

export function segmentColor(index: number): SegmentColor {
  return SEGMENT_COLORS[
    ((index % SEGMENT_COLORS.length) + SEGMENT_COLORS.length) % SEGMENT_COLORS.length
  ];
}

export function segmentColorByName(index: number): string {
  return segmentColor(index).name;
}
