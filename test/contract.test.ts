/**
 * Contract drift guard. kinds.json at the repo root is vendored from
 * homeplane-runtime (the generated device-contract artifact); re-vendor it when
 * the contract changes. These tests pin every hand-mirrored contract name in
 * this repo — the KINDS registry and the field literals inside the codecs — to
 * that artifact, so a renamed contract field fails here instead of silently
 * bridging stale values to Matter.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import { KINDS } from "../src/model.js";
import { codecs } from "../src/codec/index.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

interface ContractKind {
  status: string[];
  desired: string[] | null;
}

const contract: Record<string, ContractKind> = JSON.parse(
  readFileSync(join(root, "kinds.json"), "utf8"),
).kinds;

/** XR status fields derived from claim conditions, not claim data. */
const COMMON_STATUS = ["reachable", "lowBattery"];

function fieldsOf(kinds: string[]): { readable: Set<string>; desired: Set<string> } {
  const readable = new Set<string>(COMMON_STATUS);
  const desired = new Set<string>();
  for (const kind of kinds) {
    const entry = contract[kind.toLowerCase()];
    expect(entry, `kind ${kind} missing from kinds.json`).toBeDefined();
    for (const f of entry.status) readable.add(f);
    for (const f of entry.desired ?? []) {
      readable.add(f); // observed() falls back to spec
      desired.add(f);
    }
  }
  return { readable, desired };
}

describe("model KINDS", () => {
  it("every exposed kind exists in the device contract", () => {
    for (const { kind } of KINDS) {
      expect(contract[kind.toLowerCase()], `${kind} missing from kinds.json`).toBeDefined();
    }
  });
});

describe("codec field literals", () => {
  for (const codec of codecs) {
    const file = `${codec.kinds[0].toLowerCase()}.ts`;
    it(`${file} only uses contract fields of ${codec.kinds.join("/")}`, () => {
      const src = readFileSync(join(root, "src", "codec", file), "utf8");
      const { readable, desired } = fieldsOf(codec.kinds);

      // homeplane -> Matter reads: observed(obj, "field") / has(obj, "field")
      const reads = [...src.matchAll(/\b(?:observed|has)\(obj(?: as never)?,\s*"(\w+)"\)/g)];
      expect(reads.length, `${file}: no field reads found — scan pattern broken?`).toBeGreaterThan(0);
      for (const [, field] of reads) {
        expect(readable.has(field), `${file} reads "${field}", not a contract field`).toBe(true);
      }

      // Matter -> homeplane writes: patch({ field: ... })
      for (const [, field] of src.matchAll(/\bpatch\(\{\s*(\w+):/g)) {
        expect(desired.has(field), `${file} patches "${field}", not a desired field`).toBe(true);
      }
    });
  }
});
