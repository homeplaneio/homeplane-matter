/**
 * MotionSensor codec -> Matter Occupancy Sensor (observe-only). OccupancySensing
 * cluster with the PassiveInfrared feature; the server derives occupancySensorType
 * and occupancySensorTypeBitmap from the feature. homeplane `motion` maps to
 * occupancy.occupied.
 */

import { Endpoint } from "@matter/main";
import { BridgedDeviceBasicInformationServer } from "@matter/main/behaviors/bridged-device-basic-information";
import { OccupancySensingServer } from "@matter/main/behaviors/occupancy-sensing";
import { OccupancySensorDevice } from "@matter/main/devices/occupancy-sensor";
import { type Codec, type AnyEndpoint, observed, asBool, isReachable } from "./types.js";
import { bridgedInit } from "./light.js";

const PirOccupancySensingServer = OccupancySensingServer.with("PassiveInfrared");

export const motionSensorCodec: Codec = {
  kinds: ["MotionSensor"],

  create(id, bridged): AnyEndpoint {
    return new Endpoint(
      OccupancySensorDevice.with(PirOccupancySensingServer, BridgedDeviceBasicInformationServer),
      {
        id,
        ...bridgedInit(bridged),
      },
    );
  },

  async sync(ep, obj): Promise<void> {
    const motion = asBool(observed(obj, "motion"));
    const patch: Record<string, unknown> = {
      bridgedDeviceBasicInformation: { reachable: isReachable(obj) },
    };
    if (motion !== undefined) {
      patch.occupancySensing = { occupancy: { occupied: motion } };
    }
    await ep.set(patch);
  },

  // Observe-only: no commands to bind back to the XR.
  bind(): void {},
};
