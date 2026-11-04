import { describe, it, expect } from "vitest";
import {
  pctToLevel,
  levelToPct,
  kelvinToMired,
  miredToKelvin,
  rgbToXy,
  xyToRgb,
  coverPosToMatter100ths,
  matter100thsToCoverPos,
  celsiusToCenti,
  centiToCelsius,
  clamp,
} from "../src/codec/units.js";

describe("clamp", () => {
  it("bounds values", () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });
});

describe("brightness % <-> Matter level", () => {
  it("maps endpoints", () => {
    expect(pctToLevel(100)).toBe(254);
    expect(pctToLevel(1)).toBe(3); // round(2.54)
    expect(levelToPct(254)).toBe(100);
    expect(levelToPct(1)).toBe(1); // clamped to min 1
  });
  it("clamps out-of-range", () => {
    expect(pctToLevel(0)).toBe(3); // clamped to 1% -> level 3
    expect(pctToLevel(200)).toBe(254);
    expect(levelToPct(0)).toBe(1);
    expect(levelToPct(999)).toBe(100);
  });
  it("round-trips without runaway drift (±1 level)", () => {
    for (let pct = 1; pct <= 100; pct++) {
      const back = levelToPct(pctToLevel(pct));
      expect(Math.abs(back - pct)).toBeLessThanOrEqual(1);
    }
  });
});

describe("color temperature Kelvin <-> mired", () => {
  it("converts and clamps to 2000..9000K", () => {
    expect(kelvinToMired(2000)).toBe(500);
    expect(kelvinToMired(10000)).toBe(kelvinToMired(9000)); // clamped
    expect(miredToKelvin(500)).toBe(2000);
    expect(miredToKelvin(0)).toBe(9000); // guard against divide-by-zero
  });
  it("round-trips near the range", () => {
    for (const k of [2700, 3000, 4000, 5000, 6500]) {
      expect(Math.abs(miredToKelvin(kelvinToMired(k)) - k)).toBeLessThan(60);
    }
  });
});

describe("RGB <-> Matter CIE xy", () => {
  it("stays within the Matter uint16 cap", () => {
    for (const rgb of [
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 255, b: 0 },
      { r: 0, g: 0, b: 255 },
      { r: 255, g: 255, b: 255 },
    ]) {
      const { x, y } = rgbToXy(rgb);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(65279);
      expect(y).toBeLessThanOrEqual(65279);
    }
  });
  it("red lands in the red region of the CIE diagram (x high, y low)", () => {
    const { x, y } = rgbToXy({ r: 255, g: 0, b: 0 });
    expect(x / 65536).toBeGreaterThan(0.6);
    expect(y / 65536).toBeLessThan(0.4);
  });
  it("round-trips the hue of saturated colors (channel ordering preserved)", () => {
    for (const rgb of [
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 255, b: 0 },
      { r: 0, g: 0, b: 255 },
      { r: 255, g: 255, b: 0 },
    ]) {
      const back = xyToRgb(rgbToXy(rgb));
      // The dominant channel(s) should remain dominant after the round trip.
      const domIn = Object.entries(rgb).filter(([, v]) => v === 255).map(([k]) => k);
      const maxOut = Math.max(back.r, back.g, back.b);
      for (const ch of domIn) {
        expect(back[ch as "r" | "g" | "b"]).toBeGreaterThanOrEqual(maxOut - 10);
      }
    }
  });
});

describe("cover position inversion", () => {
  it("homeplane 0=closed -> Matter 10000=closed", () => {
    expect(coverPosToMatter100ths(0)).toBe(10000);
    expect(coverPosToMatter100ths(100)).toBe(0);
    expect(coverPosToMatter100ths(50)).toBe(5000);
  });
  it("Matter -> homeplane inverts back", () => {
    expect(matter100thsToCoverPos(10000)).toBe(0);
    expect(matter100thsToCoverPos(0)).toBe(100);
    expect(matter100thsToCoverPos(2500)).toBe(75);
  });
  it("round-trips every position", () => {
    for (let p = 0; p <= 100; p++) {
      expect(matter100thsToCoverPos(coverPosToMatter100ths(p))).toBe(p);
    }
  });
});

describe("temperature °C <-> centi-degrees", () => {
  it("scales by 100", () => {
    expect(celsiusToCenti(21)).toBe(2100);
    expect(celsiusToCenti(21.5)).toBe(2150);
    expect(centiToCelsius(2150)).toBe(21.5);
    expect(centiToCelsius(2133)).toBe(21.3);
  });
});
