/**
 * Device-contract model, mirrored from homeplane-ui's mapper so the two northbound
 * exporters agree on kinds, naming and the homeplane.io/v1alpha1 API surface.
 */

export const GROUP = "homeplane.io";
export const VERSION = "v1alpha1";

export interface KindInfo {
  /** Home API kind, e.g. "Light". */
  kind: string;
  /** Plural resource used in the API path, e.g. "lights". */
  resource: string;
}

/**
 * The device kinds we expose over Matter. Group is intentionally omitted (it is a
 * composite fan-out; member devices are exposed individually).
 */
export const KINDS: KindInfo[] = [
  { kind: "Light", resource: "lights" },
  { kind: "Switch", resource: "switches" },
  { kind: "Cover", resource: "covers" },
  { kind: "Thermostat", resource: "thermostats" },
  { kind: "WallThermostat", resource: "wallthermostats" },
  { kind: "WaterHeater", resource: "waterheaters" },
  { kind: "Contact", resource: "contacts" },
  { kind: "MotionSensor", resource: "motionsensors" },
  { kind: "Button", resource: "buttons" },
];

export function resourceForKind(kind: string): string | undefined {
  return KINDS.find((k) => k.kind === kind)?.resource;
}

/** A reference to one device XR. */
export interface XRRef {
  kind: string;
  namespace: string;
  name: string;
}

export function refKey(ref: XRRef): string {
  return `${ref.kind}/${ref.namespace}/${ref.name}`;
}

/** Matter endpoint id — must be stable across restarts and unique within the bridge. */
export function endpointId(ref: XRRef): string {
  return `${slug(ref.namespace)}-${slug(ref.kind)}-${slug(ref.name)}`;
}

/**
 * Lowercase, alphanumeric-with-dashes slug. Matches homeplane-ui's Slug() shape but
 * uses '-' (matter.js endpoint ids disallow some characters; '-' is safe).
 */
export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Human title used as the Matter node label when no voice-name annotation is set. */
export function humanize(name: string): string {
  return name
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The raw unstructured XR object shape we care about. */
export interface XRObject {
  apiVersion?: string;
  kind?: string;
  metadata: {
    name: string;
    namespace: string;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
  };
  spec?: Record<string, unknown>;
  status?: Record<string, unknown>;
}

export function refOf(kind: string, obj: XRObject): XRRef {
  return { kind, namespace: obj.metadata.namespace, name: obj.metadata.name };
}
