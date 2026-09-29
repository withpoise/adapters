import assert from "node:assert/strict";
import { test } from "node:test";
import { pickSimulator } from "../src/index.ts";

const devices = {
  "com.apple.CoreSimulator.SimRuntime.iOS-26-0": [
    { udid: "A", name: "iPhone 17", state: "Shutdown" },
    { udid: "B", name: "iPhone 17 Pro", state: "Booted" },
    { udid: "C", name: "iPhone 16", state: "Shutdown", isAvailable: false },
  ],
  "com.apple.CoreSimulator.SimRuntime.watchOS-26-0": [{ udid: "W", name: "Watch", state: "Booted" }],
};

// @verifies scn.runnermaestro.c8ccd2c7cb32.unit
test("uses the named UDID, else the booted iOS simulator, else the named model", () => {
  assert.equal(pickSimulator(devices, { SIMULATOR_UDID: "A" }, "iPhone 17").udid, "A");
  assert.equal(pickSimulator(devices, {}, "iPhone 17").udid, "B");
  const shutDown = { runtime: [{ udid: "A", name: "iPhone 17", state: "Shutdown" }] };
  assert.throws(() => pickSimulator(shutDown, {}, "iPhone 17"), /No iOS simulator/);
  assert.equal(pickSimulator({ "iOS-26": shutDown.runtime }, { SIMULATOR_NAME: "iPhone 17" }, "other").udid, "A");
  assert.throws(() => pickSimulator(devices, { SIMULATOR_UDID: "C" }, "iPhone 17"), /No iOS simulator/);
});
