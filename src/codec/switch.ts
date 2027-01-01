/**
 * Switch codec -> Matter On/Off Plug-in Unit (a relay). Single OnOff cluster.
 */

import { Endpoint } from "@matter/main";
import { BridgedDeviceBasicInformationServer } from "@matter/main/behaviors/bridged-device-basic-information";
import { OnOffPlugInUnitDevice } from "@matter/main/devices/on-off-plug-in-unit";
import {
  type Codec,
  type AnyEndpoint,
  observed,
  asBool,
  isReachable,
} from "./types.js";
import { bridgedInit } from "./light.js";

export const switchCodec: Codec = {
  kinds: ["Switch"],

  create(id, bridged): AnyEndpoint {
    return new Endpoint(OnOffPlugInUnitDevice.with(BridgedDeviceBasicInformationServer), {
      id,
      ...bridgedInit(bridged),
    });
  },

  async sync(ep, obj, shadow): Promise<void> {
    const power = asBool(observed(obj, "power"));
    const patch: Record<string, unknown> = {
      bridgedDeviceBasicInformation: { reachable: isReachable(obj) },
    };
    if (power !== undefined) {
      shadow.remember("onOff", power);
      patch.onOff = { onOff: power };
    }
    await ep.set(patch);
  },

  bind(ep, patch, shadow): void {
    ep.events.onOff.onOff$Changed.on((value: boolean) => {
      if (shadow.isEcho("onOff", value)) return;
      void patch({ power: value });
    });
  },
};
