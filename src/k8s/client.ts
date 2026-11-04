/**
 * Kubernetes client bootstrap. Uses the in-cluster service account when running in a
 * pod, otherwise the default kubeconfig resolution (KUBECONFIG / ~/.kube/config).
 */

import {
  KubeConfig,
  CustomObjectsApi,
  KubernetesObjectApi,
} from "@kubernetes/client-node";
import { config } from "../config.js";
import { log } from "../log.js";

export interface Clients {
  kc: KubeConfig;
  custom: CustomObjectsApi;
  objects: KubernetesObjectApi;
}

export function makeClients(): Clients {
  const kc = new KubeConfig();
  if (config.kubeconfig) {
    kc.loadFromFile(config.kubeconfig);
    log.info("loaded kubeconfig from file", { path: config.kubeconfig });
  } else {
    try {
      kc.loadFromCluster();
      log.info("using in-cluster service account");
    } catch {
      kc.loadFromDefault();
      log.info("using default kubeconfig");
    }
  }
  return {
    kc,
    custom: kc.makeApiClient(CustomObjectsApi),
    objects: KubernetesObjectApi.makeApiClient(kc),
  };
}
