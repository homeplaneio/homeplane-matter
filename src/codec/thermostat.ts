/**
 * Thermostat + WallThermostat codec -> Matter Thermostat (Heating feature).
 *
 * Mode mapping. A heating-only Matter thermostat only permits SystemMode Off/Heat
 * (Auto requires the Cooling + AutoMode features, which homeplane TRVs don't have), so
 * all homeplane modes map to Heat:
 *   homeplane Auto/Manual/Boost -> Matter SystemMode.Heat
 *   Matter Heat/Off             -> homeplane Manual
 * Because sync() remembers the Heat we wrote, our own echo is suppressed, so an XR that
 * is in Auto or Boost keeps that mode — we only patch `mode` on a genuine user change,
 * and the only distinct user signal available here is Off (mapped to Manual). Richer
 * mode round-tripping is a v1.1 item (needs Matter preset/schedule modelling).
 *
 * Temperatures are centi-degrees (0.01 °C) on the Matter side.
 */

import { Endpoint } from "@matter/main";
import { BridgedDeviceBasicInformationServer } from "@matter/main/behaviors/bridged-device-basic-information";
import { ThermostatDevice } from "@matter/main/devices/thermostat";
import { ThermostatServer } from "@matter/main/behaviors/thermostat";
import { Thermostat } from "@matter/main/clusters/thermostat";
import { type Codec, type AnyEndpoint, observed, asNum, asStr, isReachable } from "./types.js";
import { bridgedInit } from "./light.js";
import { celsiusToCenti, centiToCelsius } from "./units.js";

const HeatingThermostatServer = ThermostatServer.with("Heating");

function modeToMatter(_mode: string | undefined): Thermostat.SystemMode {
  // Heating-only thermostat: Auto/Manual/Boost all present as Heat.
  return Thermostat.SystemMode.Heat;
}

function modeToHomeplane(_mode: Thermostat.SystemMode): string {
  // Heat and Off both map to Manual (homeplane has no Off; Auto/Boost aren't user-
  // selectable over a heating-only Matter thermostat).
  return "Manual";
}

function setpointCenti(obj: never): number {
  const sp = asNum(observed(obj, "setpoint"));
  return celsiusToCenti(sp ?? 20);
}

function localTempCenti(obj: never): number | null {
  const t = asNum(observed(obj, "currentTemperature"));
  return t === undefined ? null : celsiusToCenti(t);
}

export const thermostatCodec: Codec = {
  kinds: ["Thermostat", "WallThermostat"],

  create(id, bridged, obj): AnyEndpoint {
    return new Endpoint(
      ThermostatDevice.with(HeatingThermostatServer, BridgedDeviceBasicInformationServer),
      {
        id,
        ...bridgedInit(bridged),
        thermostat: {
          systemMode: modeToMatter(asStr(observed(obj as never, "mode"))),
          controlSequenceOfOperation: Thermostat.ControlSequenceOfOperation.HeatingOnly,
          occupiedHeatingSetpoint: setpointCenti(obj as never),
          localTemperature: localTempCenti(obj as never),
          minHeatSetpointLimit: celsiusToCenti(5),
          maxHeatSetpointLimit: celsiusToCenti(30),
          absMinHeatSetpointLimit: celsiusToCenti(5),
          absMaxHeatSetpointLimit: celsiusToCenti(30),
        },
      },
    );
  },

  async sync(ep, obj, shadow): Promise<void> {
    const mode = modeToMatter(asStr(observed(obj as never, "mode")));
    const setpoint = setpointCenti(obj as never);
    shadow.remember("mode", mode);
    shadow.remember("setpoint", setpoint);
    await ep.set({
      bridgedDeviceBasicInformation: { reachable: isReachable(obj) },
      thermostat: {
        systemMode: mode,
        occupiedHeatingSetpoint: setpoint,
        localTemperature: localTempCenti(obj as never),
      },
    });
  },

  bind(ep, patch, shadow): void {
    ep.events.thermostat.occupiedHeatingSetpoint$Changed.on((value: number) => {
      if (shadow.isEcho("setpoint", value)) return;
      void patch({ setpoint: centiToCelsius(value) });
    });
    ep.events.thermostat.systemMode$Changed.on((value: Thermostat.SystemMode) => {
      if (shadow.isEcho("mode", value)) return;
      void patch({ mode: modeToHomeplane(value) });
    });
  },
};
