/**
 * Codec contract: translate one homeplane device kind to/from a Matter endpoint.
 *
 * Each codec can:
 *   - create() the Matter endpoint (device type + Bridged Device Basic Information),
 *   - sync() the XR status/spec onto Matter attributes (homeplane -> Matter),
 *   - bind() Matter command/attribute events to XR spec patches (Matter -> homeplane).
 *
 * matter.js endpoint generics are deep, so endpoints are typed loosely here; the
 * cluster/attribute names are what must stay correct.
 */

import type { Endpoint } from "@matter/main";
import type { XRObject } from "../model.js";

export type AnyEndpoint = Endpoint<any>;

export type SpecPatch = Record<string, unknown>;
export type PatchFn = (spec: SpecPatch) => Promise<void>;

/** Initial Bridged Device Basic Information for an endpoint. */
export interface BridgedInfo {
  nodeLabel: string;
  productName: string;
  serialNumber: string;
  reachable: boolean;
}

/**
 * Per-endpoint shadow of the last values we pushed to Matter. Used to suppress the
 * echo: when sync() writes an attribute, the resulting $Changed event would otherwise
 * be mistaken for an external command and patched straight back onto the XR.
 */
export class Shadow {
  private readonly values = new Map<string, unknown>();

  remember(attr: string, value: unknown): void {
    this.values.set(attr, value);
  }

  /** True when `value` equals what we last wrote for `attr` (i.e. our own echo). */
  isEcho(attr: string, value: unknown): boolean {
    return this.values.has(attr) && Object.is(this.values.get(attr), value);
  }
}

export interface Codec {
  /** homeplane kinds this codec handles. */
  kinds: string[];
  create(id: string, bridged: BridgedInfo, obj: XRObject): AnyEndpoint;
  sync(ep: AnyEndpoint, obj: XRObject, shadow: Shadow): Promise<void>;
  bind(ep: AnyEndpoint, patch: PatchFn, shadow: Shadow): void;
}

// ---- small helpers for reading XR fields -------------------------------------------

export function status(obj: XRObject): Record<string, unknown> {
  return obj.status ?? {};
}

export function spec(obj: XRObject): Record<string, unknown> {
  return obj.spec ?? {};
}

/** Prefer status (observed), fall back to spec (desired) — matches homeplane-ui. */
export function observed(obj: XRObject, field: string): unknown {
  const s = status(obj);
  if (field in s && s[field] !== undefined && s[field] !== null) return s[field];
  const sp = spec(obj);
  return sp[field];
}

export function asBool(v: unknown): boolean | undefined {
  return typeof v === "boolean" ? v : undefined;
}

export function asNum(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

export function asStr(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

/** reachable defaults to true when absent, matching the contract. */
export function isReachable(obj: XRObject): boolean {
  const v = asBool(status(obj).reachable);
  return v === undefined ? true : v;
}
