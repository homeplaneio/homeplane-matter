/**
 * The MatterBridge custom resource (integrations.homeplane.io/v1alpha1): selection of
 * rooms/devices to expose, plus status we publish back (pairing codes, fabrics, count)
 * so the frontend can render the QR and pairing state.
 */

import {
  PatchStrategy,
  setHeaderOptions,
  type CustomObjectsApi,
} from "@kubernetes/client-node";
import type { LabelSelector } from "./selectors.js";
import { FIELD_MANAGER } from "./patch.js";
import { log } from "../log.js";

export const INTEGRATIONS_GROUP = "integrations.homeplane.io";
export const INTEGRATIONS_VERSION = "v1alpha1";
export const MATTERBRIDGE_PLURAL = "matterbridges";

export interface MatterBridgeSpec {
  namespaceSelector?: LabelSelector;
  deviceSelector?: LabelSelector;
  /** Open a fresh commissioning window so another ecosystem can be added (multi-admin). */
  openCommissioningWindow?: boolean;
}

export interface MatterBridgeFabric {
  vendorId?: number;
  label?: string;
  fabricIndex?: number;
}

export interface MatterBridgeStatus {
  commissioning?: {
    windowOpen?: boolean;
    manualPairingCode?: string;
    qrPairingCode?: string;
    qrCodeUrl?: string;
  };
  fabrics?: MatterBridgeFabric[];
  exposedDevices?: number;
  observedGeneration?: number;
}

export interface MatterBridge {
  apiVersion?: string;
  kind?: string;
  metadata: {
    name: string;
    namespace: string;
    generation?: number;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
  };
  spec?: MatterBridgeSpec;
  status?: MatterBridgeStatus;
}

/** SSA-patch the /status subresource of the MatterBridge CR. */
export async function writeStatus(
  custom: CustomObjectsApi,
  namespace: string,
  name: string,
  status: MatterBridgeStatus,
): Promise<void> {
  const body = {
    apiVersion: `${INTEGRATIONS_GROUP}/${INTEGRATIONS_VERSION}`,
    kind: "MatterBridge",
    metadata: { name, namespace },
    status,
  };
  try {
    // The generated client defaults PATCH to application/json-patch+json; we send a
    // merge-patch object (status is owned solely by homeplane-matter, and we always
    // write the full snapshot), so the content type must be set explicitly or the
    // apiserver rejects the body as a malformed JSON-Patch array.
    await custom.patchNamespacedCustomObjectStatus(
      {
        group: INTEGRATIONS_GROUP,
        version: INTEGRATIONS_VERSION,
        namespace,
        plural: MATTERBRIDGE_PLURAL,
        name,
        body,
        fieldManager: FIELD_MANAGER,
      } as never,
      setHeaderOptions("Content-Type", PatchStrategy.MergePatch),
    );
  } catch (err) {
    log.warn("failed to write MatterBridge status", { name, err: String(err) });
  }
}
