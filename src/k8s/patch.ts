/**
 * Server-Side Apply of XR spec patches, mirroring homeplane-ui's write path:
 * field manager "homeplane-matter", force=true so a voice command takes ownership of
 * the fields it sets (co-existing with homeplane-ui and Rules via SSA).
 */

import { PatchStrategy, type KubernetesObjectApi } from "@kubernetes/client-node";
import { GROUP, VERSION, resourceForKind, type XRRef } from "../model.js";
import { log } from "../log.js";

export const FIELD_MANAGER = "homeplane-matter";

export async function applySpec(
  objects: KubernetesObjectApi,
  ref: XRRef,
  spec: Record<string, unknown>,
): Promise<void> {
  const body = {
    apiVersion: `${GROUP}/${VERSION}`,
    kind: ref.kind,
    metadata: { name: ref.name, namespace: ref.namespace },
    spec,
  };
  // patch(spec, pretty, dryRun, fieldManager, force, patchStrategy)
  await objects.patch(
    body,
    undefined,
    undefined,
    FIELD_MANAGER,
    true,
    PatchStrategy.ServerSideApply,
  );
  log.debug("applied spec", { ref: `${ref.kind}/${ref.namespace}/${ref.name}`, spec });
}

/** Guard so callers fail fast on an unmapped kind rather than producing a bad path. */
export function assertKnownKind(kind: string): void {
  if (!resourceForKind(kind)) throw new Error(`unknown homeplane kind: ${kind}`);
}
