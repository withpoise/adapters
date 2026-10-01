// The iOS simulator a Maestro batch runs on: which one, booting it,
// installing the app afresh, and recording it.
import { type ChildProcess, spawn } from "node:child_process";
import { type ProcessRunner, runRequired } from "@jensvansteen/stele-adapter-kit";

export interface SimulatorDevice {
  udid: string;
  name: string;
  state: string;
  isAvailable?: boolean;
}

/**
 * `SIMULATOR_UDID` when set; otherwise the booted iOS simulator; otherwise the
 * one named `name`.
 *
 * @implements req.runnermaestro.998abf9b3a5d Choose the simulator
 */
export function pickSimulator(
  devicesByRuntime: Readonly<Record<string, readonly SimulatorDevice[]>>,
  environment: Readonly<Record<string, string | undefined>>,
  name: string,
): SimulatorDevice {
  const devices = Object.entries(devicesByRuntime)
    .filter(([runtime]) => runtime.includes("iOS"))
    .flatMap(([, list]) => list)
    .filter((device) => device.isAvailable !== false);
  const udid = environment["SIMULATOR_UDID"];
  const wanted =
    udid !== undefined && udid !== ""
      ? devices.find((device) => device.udid === udid)
      : (devices.find((device) => device.state === "Booted") ??
        devices.find((device) => device.name === (environment["SIMULATOR_NAME"] ?? name)));
  if (wanted === undefined) {
    throw new Error("No iOS simulator found; set SIMULATOR_UDID or SIMULATOR_NAME");
  }
  return wanted;
}

export interface Recording {
  stop: () => Promise<void>;
}

export interface Device {
  ensure: () => Promise<string>;
  install: (udid: string, appId: string, app: string) => Promise<void>;
  record: (udid: string, file: string) => Promise<Recording>;
}

/** The simulator driven through `simctl`, which a configuration may replace. */
export function simctlDevice(options: {
  simctl: string[];
  name: string;
  runner: ProcessRunner;
  environment: NodeJS.ProcessEnv;
  cwd: string;
}): Device {
  const [program = "xcrun", ...prefix] = options.simctl;
  const simctl = (args: string[]): Promise<string> =>
    runRequired(options.runner, { command: program, args: [...prefix, ...args], cwd: options.cwd, timeoutMs: 10 * 60_000 }).then(
      (result) => result.stdout,
    );
  return {
    ensure: async () => {
      const listing = JSON.parse(await simctl(["list", "devices", "available", "-j"])) as {
        devices: Record<string, SimulatorDevice[]>;
      };
      const device = pickSimulator(listing.devices, options.environment, options.name);
      if (device.state !== "Booted") {
        await simctl(["boot", device.udid]);
      }
      await simctl(["bootstatus", device.udid, "-b"]);
      return device.udid;
    },
    // Always a fresh install: the app starts from no stored session, and its
    // embedded bundle is the one exported for this environment.
    install: async (udid, appId, app) => {
      await options.runner({ command: program, args: [...prefix, "uninstall", udid, appId], cwd: options.cwd });
      await simctl(["install", udid, app]);
    },
    record: (udid, file) => startRecording(program, [...prefix, "io", udid, "recordVideo", "--codec=h264", "--force", file]),
  };
}

function startRecording(program: string, args: string[]): Promise<Recording> {
  const recorder: ChildProcess = spawn(program, args, { stdio: ["ignore", "pipe", "pipe"] });
  const stop = (): Promise<void> => {
    if (recorder.exitCode !== null) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        recorder.kill("SIGKILL");
        resolve();
      }, 15_000);
      recorder.on("exit", () => {
        clearTimeout(timer);
        resolve();
      });
      recorder.kill("SIGINT");
    });
  };
  return new Promise((resolve) => {
    let settled = false;
    const done = (): void => {
      if (!settled) {
        settled = true;
        resolve({ stop });
      }
    };
    recorder.stderr?.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("Recording started")) {
        done();
      }
    });
    recorder.on("exit", done);
    recorder.on("error", done);
    setTimeout(done, 5_000);
  });
}
