/**
 * The Matter bridge node: one ServerNode with an Aggregator endpoint, one bridged
 * endpoint per exposed device. Holds the endpoint registry and exposes commissioning
 * state (pairing codes, fabrics) for the MatterBridge status.
 */

import { Endpoint, Environment, ServerNode, VendorId } from "@matter/main";
import { AggregatorEndpoint } from "@matter/main/endpoints/aggregator";
import { config } from "../config.js";
import { log } from "../log.js";
import { endpointId, refKey, type XRRef, type XRObject } from "../model.js";
import { codecFor, Shadow, type Codec, type AnyEndpoint } from "../codec/index.js";
import { isReachable } from "../codec/types.js";
import type { ExposedDevice } from "../k8s/watcher.js";
import type { MatterBridgeFabric } from "../k8s/bridgecr.js";

interface Handle {
  ep: AnyEndpoint;
  codec: Codec;
  shadow: Shadow;
  ref: XRRef;
}

export type PatchFn = (ref: XRRef, spec: Record<string, unknown>) => Promise<void>;

/**
 * BridgedDeviceBasicInformation strings (nodeLabel, productName, serialNumber) are
 * constrained to 32 chars by the Matter spec; endpoint ids built from
 * namespace/kind/name routinely exceed that. Keep the tail — the discriminating
 * part of homeplane ids (device MAC, channel index) is at the end.
 */
function matter32(s: string): string {
  return s.length <= 32 ? s : s.slice(-32);
}

export interface PairingInfo {
  windowOpen: boolean;
  qrPairingCode?: string;
  manualPairingCode?: string;
  qrCodeUrl?: string;
}

export class Bridge {
  private server: any;
  private aggregator!: Endpoint<typeof AggregatorEndpoint>;
  private readonly handles = new Map<string, Handle>();

  constructor(private readonly patch: PatchFn) {}

  async start(onCommissioningChange: () => void): Promise<void> {
    const environment = Environment.default;
    environment.vars.set("storage.path", config.storagePath);

    const uniqueId = `homeplane-${config.bridge.namespace}-${config.bridge.name}`;
    this.server = await ServerNode.create({
      id: uniqueId,
      network: { port: config.matter.port },
      commissioning: {
        passcode: config.matter.passcode,
        discriminator: config.matter.discriminator,
      },
      productDescription: {
        name: config.matter.productName,
        deviceType: AggregatorEndpoint.deviceType,
      },
      basicInformation: {
        vendorName: config.matter.vendorName,
        vendorId: VendorId(config.matter.vendorId),
        productName: config.matter.productName,
        productLabel: config.matter.productName,
        productId: config.matter.productId,
        nodeLabel: config.matter.productName,
        serialNumber: uniqueId,
        uniqueId,
      },
    });

    this.aggregator = new Endpoint(AggregatorEndpoint, { id: "aggregator" });
    await this.server.add(this.aggregator);

    this.server.lifecycle.commissioned.on(() => {
      log.info("bridge commissioned by a new fabric");
      onCommissioningChange();
    });
    this.server.lifecycle.decommissioned.on(() => {
      log.info("bridge decommissioned");
      onCommissioningChange();
    });
    this.server.events.commissioning.fabricsChanged.on(() => onCommissioningChange());

    await this.server.start();
    this.logPairing();
  }

  pairingInfo(): PairingInfo {
    const c = this.server?.state?.commissioning;
    const codes = c?.pairingCodes ?? {};
    const fabricCount = Object.keys(c?.fabrics ?? {}).length;
    return {
      windowOpen: fabricCount === 0,
      qrPairingCode: codes.qrPairingCode,
      manualPairingCode: codes.manualPairingCode,
      qrCodeUrl: codes.qrPairingCode
        ? `https://project-chip.github.io/connectedhomeip/qrcode.html?data=${codes.qrPairingCode}`
        : undefined,
    };
  }

  fabrics(): MatterBridgeFabric[] {
    const fabrics = this.server?.state?.commissioning?.fabrics ?? {};
    return Object.values(fabrics).map((f: any) => ({
      vendorId: f.rootVendorId,
      label: f.label,
      fabricIndex: f.fabricIndex,
    }));
  }

  exposedCount(): number {
    return this.handles.size;
  }

  /** refKeys of all currently-exposed endpoints. */
  keys(): string[] {
    return [...this.handles.keys()];
  }

  has(ref: XRRef): boolean {
    return this.handles.has(refKey(ref));
  }

  async addDevice(ex: ExposedDevice): Promise<void> {
    const codec = codecFor(ex.ref.kind);
    if (!codec) {
      log.debug("no Matter codec for kind, skipping", { kind: ex.ref.kind });
      return;
    }
    const id = endpointId(ex.ref);
    const bridged = {
      nodeLabel: matter32(ex.nodeLabel),
      productName: matter32(`${ex.ref.kind} ${ex.nodeLabel}`),
      serialNumber: matter32(id),
      reachable: isReachable(ex.obj),
    };
    const ep = codec.create(id, bridged, ex.obj);
    await this.aggregator.add(ep);
    const shadow = new Shadow();
    codec.bind(ep, (spec) => this.patch(ex.ref, spec), shadow);
    this.handles.set(refKey(ex.ref), { ep, codec, shadow, ref: ex.ref });
    await codec.sync(ep, ex.obj, shadow);
    log.info("exposed device", { ref: refKey(ex.ref), label: ex.nodeLabel });
  }

  async syncDevice(ref: XRRef, obj: XRObject): Promise<void> {
    const h = this.handles.get(refKey(ref));
    if (!h) return;
    try {
      await h.codec.sync(h.ep, obj, h.shadow);
    } catch (err) {
      log.warn("sync failed", { ref: refKey(ref), err: String(err) });
    }
  }

  async removeDevice(ref: XRRef): Promise<void> {
    const h = this.handles.get(refKey(ref));
    if (!h) return;
    await h.ep.close();
    this.handles.delete(refKey(ref));
    log.info("un-exposed device", { ref: refKey(ref) });
  }

  async close(): Promise<void> {
    await this.server?.close();
  }

  private logPairing(): void {
    const p = this.pairingInfo();
    if (p.windowOpen && p.manualPairingCode) {
      log.info("bridge ready to commission", {
        manualPairingCode: p.manualPairingCode,
        qrCodeUrl: p.qrCodeUrl,
      });
    } else {
      log.info("bridge online (already commissioned)", { fabrics: this.fabrics().length });
    }
  }
}
