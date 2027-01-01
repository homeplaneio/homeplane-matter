/**
 * Contact codec -> Matter Contact Sensor (observe-only). BooleanState cluster.
 *
 * Matter BooleanState.stateValue for a contact sensor: true = contact CLOSED
 * (e.g. door shut), false = OPEN. homeplane `open` is the inverse, so stateValue = !open.
 */

import { Endpoint } from "@matter/main";
import { BridgedDeviceBasicInformationServer } from "@matter/main/behaviors/bridged-device-basic-information";
import { ContactSensorDevice } from "@matter/main/devices/contact-sensor";
import { type Codec, type AnyEndpoint, observed, asBool, isReachable } from "./types.js";
import { bridgedInit } from "./light.js";

export const contactCodec: Codec = {
  kinds: ["Contact"],

  create(id, bridged): AnyEndpoint {
    return new Endpoint(ContactSensorDevice.with(BridgedDeviceBasicInformationServer), {
      id,
      ...bridgedInit(bridged),
    });
  },

  async sync(ep, obj): Promise<void> {
    const open = asBool(observed(obj, "open"));
    const patch: Record<string, unknown> = {
      bridgedDeviceBasicInformation: { reachable: isReachable(obj) },
    };
    if (open !== undefined) {
      patch.booleanState = { stateValue: !open };
    }
    await ep.set(patch);
  },

  // Observe-only: no commands to bind back to the XR.
  bind(): void {},
};
