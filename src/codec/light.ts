/**
 * Light codec. Matter device type is chosen from the capabilities the XR reports:
 *   color/colorTemperature -> ExtendedColorLight
 *   brightness             -> DimmableLight
 *   power only             -> OnOffLight
 *
 * Clusters: OnOff (power), LevelControl (brightness), ColorControl (color/CT).
 */

import { Endpoint } from "@matter/main";
import { BridgedDeviceBasicInformationServer } from "@matter/main/behaviors/bridged-device-basic-information";
import { OnOffLightDevice } from "@matter/main/devices/on-off-light";
import { DimmableLightDevice } from "@matter/main/devices/dimmable-light";
import { ExtendedColorLightDevice } from "@matter/main/devices/extended-color-light";
import { ColorControl } from "@matter/main/clusters/color-control";
import {
  type Codec,
  type AnyEndpoint,
  type BridgedInfo,
  type PatchFn,
  Shadow,
  observed,
  asBool,
  asNum,
  isReachable,
} from "./types.js";
import type { XRObject } from "../model.js";
import {
  pctToLevel,
  levelToPct,
  kelvinToMired,
  miredToKelvin,
  rgbToXy,
  xyToRgb,
  type RGB,
} from "./units.js";

function has(obj: XRObject, field: string): boolean {
  return observed(obj, field) !== undefined;
}

function colorOf(obj: XRObject): RGB | undefined {
  const c = observed(obj, "color");
  if (c && typeof c === "object") {
    const { r, g, b } = c as Record<string, unknown>;
    if (typeof r === "number" && typeof g === "number" && typeof b === "number") {
      return { r, g, b };
    }
  }
  return undefined;
}

export const lightCodec: Codec = {
  kinds: ["Light"],

  create(id, bridged, obj): AnyEndpoint {
    const wantsColor = has(obj, "color") || has(obj, "colorTemperature");
    const wantsBrightness = has(obj, "brightness");
    const info = bridgedInit(bridged);
    if (wantsColor) {
      // ColorControl's ColorTemperature feature requires coherent physical mired bounds;
      // the defaults are inconsistent with the default colorTemperatureMireds. Declare the
      // range matching homeplane's 2000..9000K (mireds are inverse: 9000K=111, 2000K=500).
      // ExtendedColorLight uses the Xy + ColorTemperature features. Provide coherent
      // physical mired bounds (2000..9000K => 111..500) and valid initial xy/CT so both
      // modes pass conformance; the active mode is chosen per-update in sync().
      const minMireds = kelvinToMired(9000);
      const maxMireds = kelvinToMired(2000);
      return new Endpoint(ExtendedColorLightDevice.with(BridgedDeviceBasicInformationServer), {
        id,
        ...info,
        colorControl: {
          colorMode: ColorControl.ColorMode.ColorTemperatureMireds,
          enhancedColorMode: ColorControl.EnhancedColorMode.ColorTemperatureMireds,
          colorTempPhysicalMinMireds: minMireds,
          colorTempPhysicalMaxMireds: maxMireds,
          coupleColorTempToLevelMinMireds: minMireds,
          colorTemperatureMireds: kelvinToMired(2700),
        },
      });
    }
    if (wantsBrightness) {
      return new Endpoint(DimmableLightDevice.with(BridgedDeviceBasicInformationServer), {
        id,
        ...info,
      });
    }
    return new Endpoint(OnOffLightDevice.with(BridgedDeviceBasicInformationServer), { id, ...info });
  },

  async sync(ep, obj, shadow): Promise<void> {
    const patch: Record<string, unknown> = {
      bridgedDeviceBasicInformation: { reachable: isReachable(obj) },
    };

    const power = asBool(observed(obj, "power"));
    if (power !== undefined) {
      shadow.remember("onOff", power);
      patch.onOff = { onOff: power };
    }

    if (ep.state.levelControl) {
      const bri = asNum(observed(obj, "brightness"));
      if (bri !== undefined) {
        const level = pctToLevel(bri);
        shadow.remember("level", level);
        patch.levelControl = { currentLevel: level };
      }
    }

    if (ep.state.colorControl) {
      const ct = asNum(observed(obj, "colorTemperature"));
      const rgb = colorOf(obj);
      if (rgb) {
        const { x, y } = rgbToXy(rgb);
        shadow.remember("x", x);
        shadow.remember("y", y);
        patch.colorControl = {
          colorMode: ColorControl.ColorMode.CurrentXAndCurrentY,
          enhancedColorMode: ColorControl.EnhancedColorMode.CurrentXAndCurrentY,
          currentX: x,
          currentY: y,
        };
      } else if (ct !== undefined) {
        const mireds = kelvinToMired(ct);
        shadow.remember("mireds", mireds);
        patch.colorControl = {
          colorMode: ColorControl.ColorMode.ColorTemperatureMireds,
          enhancedColorMode: ColorControl.EnhancedColorMode.ColorTemperatureMireds,
          colorTemperatureMireds: mireds,
        };
      }
    }

    await ep.set(patch);
  },

  bind(ep, patch, shadow): void {
    ep.events.onOff.onOff$Changed.on((value: boolean) => {
      if (shadow.isEcho("onOff", value)) return;
      void patch({ power: value });
    });

    if (ep.state.levelControl) {
      ep.events.levelControl.currentLevel$Changed.on((value: number) => {
        if (shadow.isEcho("level", value)) return;
        void patch({ brightness: levelToPct(value) });
      });
    }

    if (ep.state.colorControl) {
      ep.events.colorControl.colorTemperatureMireds$Changed.on((value: number) => {
        if (shadow.isEcho("mireds", value)) return;
        void patch({ colorTemperature: miredToKelvin(value) });
      });
      const onXy = () => {
        const cc = ep.state.colorControl as { currentX?: number; currentY?: number };
        const x = cc.currentX ?? 0;
        const y = cc.currentY ?? 0;
        if (shadow.isEcho("x", x) && shadow.isEcho("y", y)) return;
        void patch({ color: xyToRgb({ x, y }) });
      };
      ep.events.colorControl.currentX$Changed.on(onXy);
      ep.events.colorControl.currentY$Changed.on(onXy);
    }
  },
};

function bridgedInit(bridged: BridgedInfo) {
  return {
    bridgedDeviceBasicInformation: {
      nodeLabel: bridged.nodeLabel,
      productName: bridged.productName,
      productLabel: bridged.nodeLabel,
      serialNumber: bridged.serialNumber,
      reachable: bridged.reachable,
    },
  };
}

export { bridgedInit };
