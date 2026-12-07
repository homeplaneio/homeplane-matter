/**
 * Codec registry. Button is intentionally not exposed over Matter: it is an input
 * device with no voice-control use, and emitting Matter switch events faithfully adds
 * complexity without payoff. Watched Button XRs are simply skipped (no codec).
 */

import type { Codec } from "./types.js";
import { lightCodec } from "./light.js";
import { switchCodec } from "./switch.js";
import { coverCodec } from "./cover.js";
import { thermostatCodec } from "./thermostat.js";
import { waterHeaterCodec } from "./waterheater.js";
import { contactCodec } from "./contact.js";
import { motionSensorCodec } from "./motionsensor.js";

export const codecs: Codec[] = [
  lightCodec,
  switchCodec,
  coverCodec,
  thermostatCodec,
  waterHeaterCodec,
  contactCodec,
  motionSensorCodec,
];

const byKind = new Map<string, Codec>();
for (const c of codecs) for (const k of c.kinds) byKind.set(k, c);

export function codecFor(kind: string): Codec | undefined {
  return byKind.get(kind);
}

export * from "./types.js";
