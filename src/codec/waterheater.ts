/**
 * WaterHeater codec -> Matter Thermostat (Heating feature).
 *
 * A domestic hot-water circuit (e.g. a Buderus DHW circuit) has no dedicated,
 * widely-supported Matter device type that Alexa/Google render usefully, so it
 * is bridged as a heating-only Matter Thermostat — the same pragmatic choice
 * most bridges make for water heaters. The controllable target is the "high"
 * level setpoint; the measured water temperature is the local temperature.
 *
 * Mode mapping (heating-only Matter thermostat permits only Off/Heat):
 *   homeplane Off              -> Matter SystemMode.Off
 *   homeplane Low/High/Program/OwnProgram -> Matter SystemMode.Heat
 *   Matter Off                 -> homeplane Off
 *   Matter Heat                -> homeplane High (turn the tank on to its high level)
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

function modeToMatter(mode: string | undefined): Thermostat.SystemMode {
  return mode === "Off" ? Thermostat.SystemMode.Off : Thermostat.SystemMode.Heat;
}

function modeToHomeplane(mode: Thermostat.SystemMode): string {
  return mode === Thermostat.SystemMode.Off ? "Off" : "High";
}

// The controllable target is the high-level setpoint; fall back to the
// observed effective setpoint, then a sane default.
function setpointCenti(obj: never): number {
  const sp = asNum(observed(obj, "setpointHigh")) ?? asNum(observed(obj, "setpoint"));
  return celsiusToCenti(sp ?? 50);
}

function localTempCenti(obj: never): number | null {
  const t = asNum(observed(obj, "currentTemperature"));
  return t === undefined ? null : celsiusToCenti(t);
}

export const waterHeaterCodec: Codec = {
  kinds: ["WaterHeater"],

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
          minHeatSetpointLimit: celsiusToCenti(10),
          maxHeatSetpointLimit: celsiusToCenti(60),
          absMinHeatSetpointLimit: celsiusToCenti(10),
          absMaxHeatSetpointLimit: celsiusToCenti(60),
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
      void patch({ setpointHigh: centiToCelsius(value) });
    });
    ep.events.thermostat.systemMode$Changed.on((value: Thermostat.SystemMode) => {
      if (shadow.isEcho("mode", value)) return;
      void patch({ mode: modeToHomeplane(value) });
    });
  },
};
