/**
 * Minimal Kubernetes LabelSelector evaluation (matchLabels + matchExpressions),
 * enough to drive MatterBridge.spec.namespaceSelector / deviceSelector.
 */

export interface LabelSelectorRequirement {
  key: string;
  operator: "In" | "NotIn" | "Exists" | "DoesNotExist";
  values?: string[];
}

export interface LabelSelector {
  matchLabels?: Record<string, string>;
  matchExpressions?: LabelSelectorRequirement[];
}

/**
 * Returns true when `labels` satisfy `selector`. An empty/undefined selector matches
 * everything (Kubernetes semantics), which lets a MatterBridge expose a whole room
 * without labelling each device.
 */
export function matches(selector: LabelSelector | undefined, labels: Record<string, string> | undefined): boolean {
  if (!selector) return true;
  const l = labels ?? {};

  for (const [k, v] of Object.entries(selector.matchLabels ?? {})) {
    if (l[k] !== v) return false;
  }

  for (const req of selector.matchExpressions ?? []) {
    const has = Object.prototype.hasOwnProperty.call(l, req.key);
    const val = l[req.key];
    switch (req.operator) {
      case "Exists":
        if (!has) return false;
        break;
      case "DoesNotExist":
        if (has) return false;
        break;
      case "In":
        if (!has || !(req.values ?? []).includes(val!)) return false;
        break;
      case "NotIn":
        if (has && (req.values ?? []).includes(val!)) return false;
        break;
    }
  }
  return true;
}
