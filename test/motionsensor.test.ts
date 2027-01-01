/**
 * Codec-level test for the MotionSensor -> Occupancy Sensor mapping. Boots a real
 * (non-started) ServerNode so endpoint behaviors initialize — this is what catches
 * the OccupancySensing feature-selection requirement, which is runtime-only.
 */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Endpoint, Environment, ServerNode, VendorId } from "@matter/main";
import { AggregatorEndpoint } from "@matter/main/endpoints/aggregator";
import { motionSensorCodec } from "../src/codec/motionsensor.js";
import { Shadow } from "../src/codec/types.js";
import type { XRObject } from "../src/model.js";

let server: Awaited<ReturnType<typeof ServerNode.create>>;
let ep: ReturnType<typeof motionSensorCodec.create>;

function xr(motion: boolean, reachable = true): XRObject {
  return {
    metadata: { name: "klingel", namespace: "eingang" },
    status: { motion, reachable },
  };
}

beforeAll(async () => {
  Environment.default.vars.set("storage.path", mkdtempSync(join(tmpdir(), "hp-matter-test-")));
  server = await ServerNode.create({
    id: "test",
    network: { port: 15540 },
    commissioning: { passcode: 20202021, discriminator: 3840 },
    productDescription: { name: "test", deviceType: AggregatorEndpoint.deviceType },
    basicInformation: {
      vendorName: "test",
      vendorId: VendorId(0xfff1),
      productName: "test",
      productLabel: "test",
      productId: 0x8000,
      nodeLabel: "test",
      serialNumber: "test",
      uniqueId: "test",
    },
  });
  const aggregator = new Endpoint(AggregatorEndpoint, { id: "aggregator" });
  await server.add(aggregator);

  ep = motionSensorCodec.create(
    "eingang-motionsensor-klingel",
    { nodeLabel: "Klingel", productName: "MotionSensor", serialNumber: "test-1", reachable: true },
    xr(false),
  );
  await aggregator.add(ep);
  motionSensorCodec.bind(ep, async () => {}, new Shadow());
});

afterAll(async () => {
  await server.close();
});

describe("motionSensorCodec", () => {
  it("derives the PIR sensor type from the PassiveInfrared feature", () => {
    const state = ep.state as Record<string, any>;
    expect(state.occupancySensing.occupancySensorTypeBitmap.pir).toBe(true);
  });

  it("tracks status.motion on occupancy.occupied", async () => {
    await motionSensorCodec.sync(ep, xr(true), new Shadow());
    expect((ep.state as Record<string, any>).occupancySensing.occupancy.occupied).toBe(true);

    await motionSensorCodec.sync(ep, xr(false), new Shadow());
    expect((ep.state as Record<string, any>).occupancySensing.occupancy.occupied).toBe(false);
  });

  it("propagates reachability", async () => {
    await motionSensorCodec.sync(ep, xr(false, false), new Shadow());
    expect((ep.state as Record<string, any>).bridgedDeviceBasicInformation.reachable).toBe(false);
  });
});
