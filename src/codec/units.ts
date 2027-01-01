/**
 * Pure unit conversions between the homeplane device contract and Matter clusters.
 *
 * These are the sharp edges (scales, inversions) where bugs live, so they are kept
 * pure and unit-tested. Ranges follow the homeplane device contract
 * (homeplane-runtime design/device-contract.md) and the Matter spec.
 *
 * homeplane units:         Matter cluster units:
 *   brightness  1..100 %     LevelControl.currentLevel          1..254
 *   colorTemp   2000..9000K  ColorControl.colorTemperatureMireds (mireds)
 *   color       r,g,b 0..255 ColorControl.currentHue/Saturation 0..254
 *   cover pos   0..100       WindowCovering liftPercent100ths   0..10000 (INVERTED)
 *   setpoint    °C           Thermostat setpoint                0.01 °C (int16)
 */

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

// ---- Brightness: homeplane 1..100 % <-> Matter LevelControl 1..254 -----------------

export function pctToLevel(pct: number): number {
  return clamp(Math.round((clamp(pct, 1, 100) / 100) * 254), 1, 254);
}

export function levelToPct(level: number): number {
  return clamp(Math.round((clamp(level, 1, 254) / 254) * 100), 1, 100);
}

// ---- Color temperature: Kelvin <-> mireds ------------------------------------------
// mired = 1_000_000 / kelvin. homeplane clamps Kelvin to 2000..9000.

export function kelvinToMired(kelvin: number): number {
  return Math.round(1_000_000 / clamp(kelvin, 2000, 9000));
}

export function miredToKelvin(mired: number): number {
  if (mired <= 0) return 9000;
  return clamp(Math.round(1_000_000 / mired), 2000, 9000);
}

// ---- Color: RGB 0..255 <-> Matter Hue/Saturation 0..254 ----------------------------
// Matter hue 0..254 maps to 0..360°, saturation 0..254 maps to 0..100 %. We always
// drive at full value (brightness is carried separately by LevelControl).

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface HueSat {
  hue: number; // 0..254
  saturation: number; // 0..254
}

export function rgbToHueSat({ r, g, b }: RGB): HueSat {
  const rn = clamp(r, 0, 255) / 255;
  const gn = clamp(g, 0, 255) / 255;
  const bn = clamp(b, 0, 255) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let hueDeg = 0;
  if (delta !== 0) {
    if (max === rn) hueDeg = ((gn - bn) / delta) % 6;
    else if (max === gn) hueDeg = (bn - rn) / delta + 2;
    else hueDeg = (rn - gn) / delta + 4;
    hueDeg *= 60;
    if (hueDeg < 0) hueDeg += 360;
  }
  const satPct = max === 0 ? 0 : delta / max;

  return {
    hue: clamp(Math.round((hueDeg / 360) * 254), 0, 254),
    saturation: clamp(Math.round(satPct * 254), 0, 254),
  };
}

export function hueSatToRgb({ hue, saturation }: HueSat): RGB {
  const h = (clamp(hue, 0, 254) / 254) * 360;
  const s = clamp(saturation, 0, 254) / 254;
  const v = 1; // full value; brightness handled by LevelControl
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (h < 60) [rp, gp, bp] = [c, x, 0];
  else if (h < 120) [rp, gp, bp] = [x, c, 0];
  else if (h < 180) [rp, gp, bp] = [0, c, x];
  else if (h < 240) [rp, gp, bp] = [0, x, c];
  else if (h < 300) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];
  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255),
  };
}

// ---- Color: RGB 0..255 <-> Matter CIE xy (CurrentX/CurrentY, 0..65535) --------------
// matter.js ExtendedColorLight uses the Xy + ColorTemperature features (not HS), so RGB
// is carried as CIE 1931 xy. Matter encodes x,y in [0,1] as uint16 (value * 65536),
// capped at 65279 per the spec.

const XY_MAX = 65279;

function srgbToLinear(c: number): number {
  const n = clamp(c, 0, 255) / 255;
  return n > 0.04045 ? Math.pow((n + 0.055) / 1.055, 2.4) : n / 12.92;
}

function linearToSrgb(c: number): number {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return clamp(Math.round(v * 255), 0, 255);
}

export interface MatterXY {
  x: number; // 0..65279
  y: number; // 0..65279
}

export function rgbToXy({ r, g, b }: RGB): MatterXY {
  const R = srgbToLinear(r);
  const G = srgbToLinear(g);
  const B = srgbToLinear(b);
  const X = R * 0.4124 + G * 0.3576 + B * 0.1805;
  const Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const Z = R * 0.0193 + G * 0.1192 + B * 0.9505;
  const sum = X + Y + Z;
  if (sum === 0) return { x: 0, y: 0 };
  return {
    x: clamp(Math.round((X / sum) * 65536), 0, XY_MAX),
    y: clamp(Math.round((Y / sum) * 65536), 0, XY_MAX),
  };
}

export function xyToRgb({ x, y }: MatterXY): RGB {
  const cx = clamp(x, 0, XY_MAX) / 65536;
  const cy = clamp(y, 0, XY_MAX) / 65536;
  if (cy === 0) return { r: 0, g: 0, b: 0 };
  // Reconstruct at full brightness (Y = 1); brightness is carried by LevelControl.
  const Y = 1;
  const X = (Y / cy) * cx;
  const Z = (Y / cy) * (1 - cx - cy);
  let R = X * 3.2406 - Y * 1.5372 - Z * 0.4986;
  let G = -X * 0.9689 + Y * 1.8758 + Z * 0.0415;
  let B = X * 0.0557 - Y * 0.204 + Z * 1.057;
  // Scale into gamut so the brightest channel is 1.0 (preserves hue).
  const max = Math.max(R, G, B, 1e-6);
  R /= max;
  G /= max;
  B /= max;
  return {
    r: linearToSrgb(Math.max(0, R)),
    g: linearToSrgb(Math.max(0, G)),
    b: linearToSrgb(Math.max(0, B)),
  };
}

// ---- Cover position: homeplane 0..100 (0=closed) <-> Matter liftPercent100ths -------
// Matter WindowCovering: 0 = fully OPEN, 10000 = fully CLOSED. homeplane is INVERTED:
// 0 = closed, 100 = open. This inversion is the classic trap (cf. Velux provider).

export function coverPosToMatter100ths(position: number): number {
  return clamp(Math.round((100 - clamp(position, 0, 100)) * 100), 0, 10000);
}

export function matter100thsToCoverPos(pct100ths: number): number {
  return clamp(100 - Math.round(clamp(pct100ths, 0, 10000) / 100), 0, 100);
}

// ---- Temperature: °C <-> Matter centi-degrees (0.01 °C int16) -----------------------

export function celsiusToCenti(c: number): number {
  return Math.round(c * 100);
}

export function centiToCelsius(v: number): number {
  return Math.round((v / 100) * 10) / 10; // one decimal place
}
