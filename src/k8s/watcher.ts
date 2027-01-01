/**
 * Watches namespaces (rooms), all device XR kinds, and the MatterBridge CR; keeps
 * in-memory caches and fires a debounced onChange() so the bridge can reconcile the
 * set of exposed endpoints. Membership = namespaceSelector(namespace labels)
 * AND deviceSelector(device labels).
 */

import {
  CoreV1Api,
  makeInformer,
  ADD,
  UPDATE,
  DELETE,
  type KubernetesObject,
  type KubernetesListObject,
  type Informer,
} from "@kubernetes/client-node";
import type { Clients } from "./client.js";
import { matches } from "./selectors.js";
import {
  INTEGRATIONS_GROUP,
  INTEGRATIONS_VERSION,
  MATTERBRIDGE_PLURAL,
  type MatterBridge,
} from "./bridgecr.js";
import { config, keys } from "../config.js";
import { GROUP, VERSION, KINDS, refKey, humanize, type XRObject, type XRRef } from "../model.js";
import { log } from "../log.js";

export interface ExposedDevice {
  ref: XRRef;
  obj: XRObject;
  /** Friendly name shown in the voice ecosystem. */
  nodeLabel: string;
  /** Room = namespace. */
  room: string;
}

export class Watcher {
  private readonly namespaces = new Map<string, Record<string, string>>();
  private readonly devices = new Map<string, Map<string, XRObject>>(); // kind -> refKey -> obj
  private bridge: MatterBridge | undefined;
  private readonly informers: Informer<KubernetesObject>[] = [];
  private changeCb: (() => void) | undefined;
  private debounce: NodeJS.Timeout | undefined;

  constructor(private readonly clients: Clients) {
    for (const k of KINDS) this.devices.set(k.kind, new Map());
  }

  onChange(cb: () => void): void {
    this.changeCb = cb;
  }

  getBridge(): MatterBridge | undefined {
    return this.bridge;
  }

  getDevice(ref: XRRef): XRObject | undefined {
    return this.devices.get(ref.kind)?.get(refKey(ref));
  }

  /** Devices currently selected by the MatterBridge CR. */
  listExposed(): ExposedDevice[] {
    const b = this.bridge;
    if (!b?.spec) return [];
    const out: ExposedDevice[] = [];
    for (const [kind, byKey] of this.devices) {
      for (const obj of byKey.values()) {
        const nsLabels = this.namespaces.get(obj.metadata.namespace);
        if (!this.namespaces.has(obj.metadata.namespace)) continue;
        if (!matches(b.spec.namespaceSelector, nsLabels)) continue;
        if (!matches(b.spec.deviceSelector, obj.metadata.labels)) continue;
        const ann = obj.metadata.annotations ?? {};
        out.push({
          ref: { kind, namespace: obj.metadata.namespace, name: obj.metadata.name },
          obj,
          nodeLabel: ann[keys.voiceNameAnnotation] ?? humanize(obj.metadata.name),
          room: obj.metadata.namespace,
        });
      }
    }
    return out;
  }

  async start(): Promise<void> {
    this.startNamespaceInformer();
    for (const k of KINDS) this.startKindInformer(k.kind, k.resource);
    this.startBridgeInformer();
    log.info("watcher started", { kinds: KINDS.map((k) => k.kind) });
  }

  async stop(): Promise<void> {
    await Promise.allSettled(this.informers.map((i) => i.stop()));
  }

  // ---- informers -------------------------------------------------------------------

  private startNamespaceInformer(): void {
    const core = this.clients.kc.makeApiClient(CoreV1Api);
    const path = "/api/v1/namespaces";
    const listFn = () => core.listNamespace() as unknown as Promise<KubernetesListObject<KubernetesObject>>;
    const informer = makeInformer(this.clients.kc, path, listFn);
    const upsert = (o: KubernetesObject) => {
      this.namespaces.set(o.metadata!.name!, o.metadata?.labels ?? {});
      this.trigger();
    };
    informer.on(ADD, upsert);
    informer.on(UPDATE, upsert);
    informer.on(DELETE, (o) => {
      this.namespaces.delete(o.metadata!.name!);
      this.trigger();
    });
    this.run(informer, "namespaces");
  }

  private startKindInformer(kind: string, plural: string): void {
    const path = `/apis/${GROUP}/${VERSION}/${plural}`;
    const listFn = () =>
      this.clients.custom.listCustomObjectForAllNamespaces({
        group: GROUP,
        version: VERSION,
        resourcePlural: plural,
      }) as unknown as Promise<KubernetesListObject<KubernetesObject>>;
    const informer = makeInformer(this.clients.kc, path, listFn);
    const byKey = this.devices.get(kind)!;
    const upsert = (o: KubernetesObject) => {
      const obj = o as unknown as XRObject;
      byKey.set(refKey({ kind, namespace: obj.metadata.namespace, name: obj.metadata.name }), obj);
      this.trigger();
    };
    informer.on(ADD, upsert);
    informer.on(UPDATE, upsert);
    informer.on(DELETE, (o) => {
      const obj = o as unknown as XRObject;
      byKey.delete(refKey({ kind, namespace: obj.metadata.namespace, name: obj.metadata.name }));
      this.trigger();
    });
    this.run(informer, plural);
  }

  private startBridgeInformer(): void {
    const path = `/apis/${INTEGRATIONS_GROUP}/${INTEGRATIONS_VERSION}/${MATTERBRIDGE_PLURAL}`;
    const listFn = () =>
      this.clients.custom.listCustomObjectForAllNamespaces({
        group: INTEGRATIONS_GROUP,
        version: INTEGRATIONS_VERSION,
        resourcePlural: MATTERBRIDGE_PLURAL,
      }) as unknown as Promise<KubernetesListObject<KubernetesObject>>;
    const informer = makeInformer(this.clients.kc, path, listFn);
    const isOurs = (o: KubernetesObject) =>
      o.metadata?.name === config.bridge.name && o.metadata?.namespace === config.bridge.namespace;
    const upsert = (o: KubernetesObject) => {
      if (!isOurs(o)) return;
      this.bridge = o as unknown as MatterBridge;
      log.info("MatterBridge config updated", { name: config.bridge.name });
      this.trigger();
    };
    informer.on(ADD, upsert);
    informer.on(UPDATE, upsert);
    informer.on(DELETE, (o) => {
      if (!isOurs(o)) return;
      this.bridge = undefined;
      log.warn("MatterBridge config deleted — nothing will be exposed");
      this.trigger();
    });
    this.run(informer, MATTERBRIDGE_PLURAL);
  }

  private run(informer: Informer<KubernetesObject>, name: string): void {
    this.informers.push(informer);
    informer.on("error", (err) => {
      log.error("informer error, restarting", { resource: name, err: String(err) });
      setTimeout(() => void informer.start(), 2000);
    });
    void informer.start();
  }

  private trigger(): void {
    if (!this.changeCb) return;
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.changeCb?.(), 200);
  }
}
