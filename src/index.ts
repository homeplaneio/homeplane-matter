/**
 * homeplane-matter entrypoint.
 *
 * Starts the Matter bridge, watches homeplane device XRs + the MatterBridge CR, and
 * reconciles the set of exposed Matter endpoints on every change. Commands from voice
 * ecosystems are translated to Server-Side-Apply patches on the XR spec; XR status
 * changes are reflected back onto Matter attributes.
 */

import { makeClients } from "./k8s/client.js";
import { Watcher } from "./k8s/watcher.js";
import { applySpec } from "./k8s/patch.js";
import { writeStatus, type MatterBridgeStatus } from "./k8s/bridgecr.js";
import { Bridge } from "./bridge/bridge.js";
import { config } from "./config.js";
import { refKey, type XRRef } from "./model.js";
import { log, errDetail } from "./log.js";

function parseKey(key: string): XRRef | undefined {
  const [kind, namespace, name] = key.split("/");
  if (!kind || !namespace || !name) return undefined;
  return { kind, namespace, name };
}

async function main(): Promise<void> {
  const clients = makeClients();
  const watcher = new Watcher(clients);
  const bridge = new Bridge((ref, spec) => applySpec(clients.objects, ref, spec));

  async function publishStatus(): Promise<void> {
    const b = watcher.getBridge();
    if (!b) return;
    const p = bridge.pairingInfo();
    const status: MatterBridgeStatus = {
      commissioning: {
        windowOpen: p.windowOpen,
        manualPairingCode: p.manualPairingCode,
        qrPairingCode: p.qrPairingCode,
        qrCodeUrl: p.qrCodeUrl,
      },
      fabrics: bridge.fabrics(),
      exposedDevices: bridge.exposedCount(),
      observedGeneration: b.metadata.generation,
    };
    await writeStatus(clients.custom, config.bridge.namespace, config.bridge.name, status);
  }

  // Converge the exposed endpoints to the MatterBridge selection. Coalesces overlapping
  // triggers: a change arriving mid-pass sets `dirty` and runs one more pass afterwards.
  let reconciling = false;
  let dirty = false;
  async function reconcile(): Promise<void> {
    if (reconciling) {
      dirty = true;
      return;
    }
    reconciling = true;
    try {
      const exposed = watcher.listExposed();
      const wanted = new Set(exposed.map((e) => refKey(e.ref)));

      for (const key of bridge.keys()) {
        if (!wanted.has(key)) {
          const ref = parseKey(key);
          if (ref) await bridge.removeDevice(ref);
        }
      }
      for (const e of exposed) {
        if (bridge.has(e.ref)) await bridge.syncDevice(e.ref, e.obj);
        else await bridge.addDevice(e);
      }
      await publishStatus();
    } catch (err) {
      log.error("reconcile failed", { err: errDetail(err) });
    } finally {
      reconciling = false;
      if (dirty) {
        dirty = false;
        void reconcile();
      }
    }
  }

  await bridge.start(() => void publishStatus());
  watcher.onChange(() => void reconcile());
  await watcher.start();
  await reconcile(); // initial pass

  log.info("homeplane-matter running", {
    bridge: `${config.bridge.namespace}/${config.bridge.name}`,
    matterPort: config.matter.port,
  });

  const shutdown = async () => {
    log.info("shutting down");
    await watcher.stop();
    await bridge.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((err: unknown) => {
  const e = err as { stack?: string };
  log.error("fatal", { err: String(e?.stack ?? err) });
  process.exit(1);
});
