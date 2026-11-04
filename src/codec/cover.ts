/**
 * Cover codec -> Matter Window Covering (Lift + PositionAwareLift).
 *
 * INVERSION: Matter liftPercent100ths has 0 = fully OPEN, 10000 = fully CLOSED;
 * homeplane position has 0 = closed, 100 = open. See units.ts.
 *
 * A controller command sets targetPositionLiftPercent100ths; we translate that to an
 * XR position patch. The provider moves the physical cover and reports status.position,
 * which we then reflect onto currentPositionLiftPercent100ths.
 */

import { Endpoint } from "@matter/main";
import { BridgedDeviceBasicInformationServer } from "@matter/main/behaviors/bridged-device-basic-information";
import { WindowCoveringDevice } from "@matter/main/devices/window-covering";
import { WindowCoveringServer } from "@matter/main/behaviors/window-covering";
import { type Codec, type AnyEndpoint, observed, asNum, isReachable } from "./types.js";
import { bridgedInit } from "./light.js";
import { coverPosToMatter100ths, matter100thsToCoverPos } from "./units.js";

const LiftWindowCoveringServer = WindowCoveringServer.with("Lift", "PositionAwareLift");

function positionOf(obj: { status?: Record<string, unknown>; spec?: Record<string, unknown> }): number {
  const p = asNum(observed(obj as never, "position"));
  return p ?? 0;
}

export const coverCodec: Codec = {
  kinds: ["Cover"],

  create(id, bridged, obj): AnyEndpoint {
    const lift = coverPosToMatter100ths(positionOf(obj));
    return new Endpoint(
      WindowCoveringDevice.with(LiftWindowCoveringServer, BridgedDeviceBasicInformationServer),
      {
        id,
        ...bridgedInit(bridged),
        windowCovering: {
          currentPositionLiftPercent100ths: lift,
          targetPositionLiftPercent100ths: lift,
        },
      },
    );
  },

  async sync(ep, obj, shadow): Promise<void> {
    const lift = coverPosToMatter100ths(positionOf(obj));
    shadow.remember("coverTarget", lift);
    shadow.remember("coverCurrent", lift);
    await ep.set({
      bridgedDeviceBasicInformation: { reachable: isReachable(obj) },
      windowCovering: {
        currentPositionLiftPercent100ths: lift,
        targetPositionLiftPercent100ths: lift,
      },
    });
  },

  bind(ep, patch, shadow): void {
    ep.events.windowCovering.targetPositionLiftPercent100ths$Changed.on((value: number) => {
      if (shadow.isEcho("coverTarget", value)) return;
      void patch({ position: matter100thsToCoverPos(value) });
    });
  },
};
