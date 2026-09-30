// How the adapter reaches Paper: one MCP endpoint, today Paper Desktop's
// stdio relay (`paper mcp`), which forwards to the running Desktop app. A
// remote Paper MCP would be another `PaperEndpoint`; discovery, capture, and
// the digests only see tool answers, so they would not change.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

/** The relay inside the Paper app bundle on macOS. */
export const APP_BUNDLE_RELAY = "/Applications/Paper.app/Contents/Resources/app.asar.unpacked/dist/cli-bin/darwin-arm64/paper";
/** Where Paper Desktop installs its CLI when it opens. */
export const INSTALLED_RELAY = path.join(homedir(), ".paper", "bin", "paper");
export const PROTOCOL_VERSION = "2025-06-18";
export const HANDSHAKE_TIMEOUT_MS = 10_000;
export const CALL_TIMEOUT_MS = 60_000;

/** Paper cannot be reached: no relay, no handshake, or Paper Desktop is not running. The adapter exits with 3. */
export class PaperUnavailableError extends Error {}

/** One MCP endpoint of Paper: JSON-RPC requests after the handshake. */
export interface PaperEndpoint {
  request: (method: string, params: Record<string, unknown>) => Promise<unknown>;
  close: () => Promise<void>;
}

/**
 * The relay to start: `STELE_UI_PAPER_RELAY`, else the configured path, else
 * the app bundle's on macOS, else the CLI Paper Desktop installs.
 */
export function resolveRelay(
  env: Readonly<Record<string, string | undefined>>,
  configured: string | undefined,
  exists: (file: string) => boolean = existsSync,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const named = env["STELE_UI_PAPER_RELAY"] ?? configured;
  if (named !== undefined && named !== "") {
    return named;
  }
  if (platform === "darwin" && exists(APP_BUNDLE_RELAY)) {
    return APP_BUNDLE_RELAY;
  }
  return exists(INSTALLED_RELAY) ? INSTALLED_RELAY : undefined;
}

/**
 * Paper's answers that mean it cannot serve the adapter now: Desktop is closed
 * ("Paper Desktop isn't running. …"), or the account's MCP allowance is used
 * up ("Weekly MCP limit reached. It resets in 3 days. …").
 */
export function saysPaperIsUnavailable(text: string): boolean {
  return /paper desktop (isn't|is not) running|mcp limit reached/i.test(text);
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Paper Desktop's relay over stdio: newline-delimited JSON-RPC 2.0, started
 * without a shell.
 *
 * @implements req.uipaper.133cc0ba787f Speak MCP through the configured relay
 */
export class StdioRelayEndpoint implements PaperEndpoint {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, Pending>();
  private nextId = 0;
  private buffer = "";
  private stderr = "";
  private failure: PaperUnavailableError | undefined;

  private constructor(relay: string, env: NodeJS.ProcessEnv) {
    this.child = spawn(relay, ["mcp"], { stdio: ["pipe", "pipe", "pipe"], env });
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk: string) => this.receive(chunk));
    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-2000);
    });
    this.child.on("error", (error: NodeJS.ErrnoException) => {
      this.fail(new PaperUnavailableError(`the Paper relay ${relay} could not start (${error.code ?? error.message}); install Paper Desktop or set STELE_UI_PAPER_RELAY`));
    });
    this.child.on("exit", (code, signal) => {
      this.fail(new PaperUnavailableError(`the Paper relay exited (${signal ?? String(code)})${this.stderr.trim() === "" ? "" : `: ${this.stderr.trim()}`}`));
    });
    this.child.stdin.on("error", () => undefined);
  }

  /** Starts `<relay> mcp` and completes the MCP handshake. */
  static async start(relay: string, env: NodeJS.ProcessEnv = process.env, timeoutMs = HANDSHAKE_TIMEOUT_MS): Promise<StdioRelayEndpoint> {
    const endpoint = new StdioRelayEndpoint(relay, env);
    try {
      const answer = (await endpoint.send(
        "initialize",
        { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "stele-ui-paper", version: "0.1.0" } },
        timeoutMs,
      )) as { protocolVersion?: unknown };
      if (typeof answer.protocolVersion !== "string") {
        throw new PaperUnavailableError("the Paper relay answered the handshake without a protocol version");
      }
      endpoint.write({ jsonrpc: "2.0", method: "notifications/initialized" });
      return endpoint;
    } catch (error) {
      await endpoint.close();
      throw error instanceof PaperUnavailableError ? error : new PaperUnavailableError(`the Paper relay did not complete the handshake: ${(error as Error).message}`);
    }
  }

  request(method: string, params: Record<string, unknown>): Promise<unknown> {
    return this.send(method, params, CALL_TIMEOUT_MS);
  }

  async close(): Promise<void> {
    if (this.child.exitCode === null && this.child.signalCode === null && this.child.pid !== undefined) {
      const exited = new Promise((resolve) => this.child.once("exit", resolve));
      this.child.stdin.end();
      this.child.kill();
      await exited;
    }
    this.fail(new PaperUnavailableError("the Paper relay was closed"));
  }

  private send(method: string, params: Record<string, unknown>, timeoutMs: number): Promise<unknown> {
    if (this.failure !== undefined) {
      return Promise.reject(this.failure);
    }
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new PaperUnavailableError(`the Paper relay did not answer ${method} within ${String(timeoutMs / 1000)} s`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.write({ jsonrpc: "2.0", id, method, params });
    });
  }

  private write(message: object): void {
    if (this.child.stdin.writable) {
      this.child.stdin.write(`${JSON.stringify(message)}\n`);
    }
  }

  private receive(chunk: string): void {
    this.buffer += chunk;
    for (let end = this.buffer.indexOf("\n"); end >= 0; end = this.buffer.indexOf("\n")) {
      const line = this.buffer.slice(0, end).trim();
      this.buffer = this.buffer.slice(end + 1);
      if (line === "") {
        continue;
      }
      let message: { id?: number; result?: unknown; error?: { message?: string } };
      try {
        message = JSON.parse(line) as typeof message;
      } catch {
        continue;
      }
      const waiting = message.id === undefined ? undefined : this.pending.get(message.id);
      if (waiting === undefined || message.id === undefined) {
        continue;
      }
      this.pending.delete(message.id);
      clearTimeout(waiting.timer);
      if (message.error !== undefined) {
        const text = message.error.message ?? JSON.stringify(message.error);
        waiting.reject(saysPaperIsUnavailable(text) ? new PaperUnavailableError(text) : new Error(`Paper answered an error: ${text}`));
      } else {
        waiting.resolve(message.result);
      }
    }
  }

  private fail(error: PaperUnavailableError): void {
    this.failure ??= error;
    for (const [id, waiting] of this.pending) {
      clearTimeout(waiting.timer);
      waiting.reject(this.failure);
      this.pending.delete(id);
    }
  }
}
