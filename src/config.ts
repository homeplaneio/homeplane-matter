/**
 * Runtime configuration, sourced from environment variables.
 *
 * Selection of which devices to expose is NOT configured here — it comes from the
 * MatterBridge custom resource (integrations.homeplane.io/v1alpha1) named below.
 */

function num(name: string, def: number): number {
  const v = process.env[name];
  if (v === undefined || v === "") return def;
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

function str(name: string, def: string): string {
  const v = process.env[name];
  return v === undefined || v === "" ? def : v;
}

export const config = {
  // How to reach the cluster. Empty = in-cluster service account, else kubeconfig default rules.
  kubeconfig: process.env.KUBECONFIG ?? "",

  // The MatterBridge CR that defines which rooms/devices to expose.
  bridge: {
    namespace: str("BRIDGE_CR_NAMESPACE", "homeplane-system"),
    name: str("BRIDGE_CR_NAME", "home"),
  },

  // matter.js persistent storage (fabric credentials, endpoint numbers). MUST survive restarts.
  storagePath: str("STORAGE_PATH", "./storage"),

  // Matter node identity + commissioning. The passcode/discriminator defaults are the
  // well-known matter.js development values — override in production via env/secret.
  matter: {
    port: num("MATTER_PORT", 5540),
    passcode: num("MATTER_PASSCODE", 20202021),
    discriminator: num("MATTER_DISCRIMINATOR", 3840),
    vendorId: num("MATTER_VENDOR_ID", 0xfff1),
    productId: num("MATTER_PRODUCT_ID", 0x8000),
    vendorName: str("MATTER_VENDOR_NAME", "homeplane"),
    productName: str("MATTER_PRODUCT_NAME", "homeplane bridge"),
  },
} as const;

// Label/annotation keys used across homeplane.
export const keys = {
  roomLabel: "homeplane.io/room",
  voiceLabel: "homeplane.io/voice",
  voiceNameAnnotation: "homeplane.io/voice-name",
} as const;
