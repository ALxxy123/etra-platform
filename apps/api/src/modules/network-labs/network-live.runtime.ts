import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, timingSafeEqual } from "node:crypto";
import { request } from "node:http";
import { HTTPAgent } from "ssh2";

export type RuntimeReply = {
  output?: string;
  passed?: boolean;
  score?: number;
  state?: string;
  expiresAt?: number;
  templates?: unknown[];
  protocol?: number;
};
export type RuntimeAction =
  | "health"
  | "catalog"
  | "start"
  | "status"
  | "command"
  | "submit"
  | "reset"
  | "stop";

/** Stable refusal codes from the lab worker; anything else is `unreachable`. */
export const AGENT_CODES = [
  "capacity",
  "busy",
  "expired",
  "missing",
  "not_ready",
  "unsupported_command",
  "template_unavailable",
  "device_unavailable",
  "invalid_request",
  "unavailable",
  "unreachable",
  "disabled",
] as const;
export type AgentCode = (typeof AGENT_CODES)[number];

export class NetworkAgentError extends Error {
  constructor(
    readonly code: AgentCode,
    readonly status = 503,
  ) {
    super(code);
  }
}

/**
 * Every exchange must finish well inside reverse-proxy limits (Cloudflare closes
 * at 100 s). Long work (deploy/reset) is asynchronous on the worker.
 */
export const ACTION_TIMEOUT_MS: Record<RuntimeAction, number> = {
  health: 10_000,
  catalog: 15_000,
  start: 20_000,
  status: 10_000,
  stop: 20_000,
  reset: 20_000,
  command: 45_000,
  submit: 85_000,
};

export function verifyNetworkHostKey(
  key: Buffer,
  fingerprint: string,
): boolean {
  const actual = createHash("sha256")
    .update(key)
    .digest("base64")
    .replace(/=+$/, "");
  const expected = fingerprint.replace(/^SHA256:/, "").replace(/=+$/, "");
  return (
    actual.length === expected.length &&
    timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
  );
}

const LOOPBACK = ["127.0.0.1", "localhost", "[::1]"];

@Injectable()
export class NetworkLiveRuntime implements OnModuleDestroy {
  private readonly logger = new Logger(NetworkLiveRuntime.name);
  private agent?: HTTPAgent;
  constructor(private readonly config: ConfigService) {}
  ready() {
    if (
      this.config.get("NETWORK_LIVE_ENABLED") !== "true" ||
      !this.config.get("NETWORK_LIVE_AGENT_TOKEN")
    )
      return false;
    return this.config.get("NETWORK_LIVE_SSH_HOST")
      ? [
          "NETWORK_LIVE_SSH_USER",
          "NETWORK_LIVE_SSH_PRIVATE_KEY_B64",
          "NETWORK_LIVE_SSH_HOST_KEY",
        ].every((key) => !!this.config.get(key))
      : !!this.config.get("NETWORK_LIVE_AGENT_URL");
  }
  onModuleDestroy() {
    this.agent?.destroy();
  }
  private sshAgent() {
    this.agent ??= new HTTPAgent(
      {
        host: this.config.getOrThrow<string>("NETWORK_LIVE_SSH_HOST"),
        port: Number(this.config.get("NETWORK_LIVE_SSH_PORT") ?? 22),
        username: this.config.getOrThrow<string>("NETWORK_LIVE_SSH_USER"),
        privateKey: Buffer.from(
          this.config.getOrThrow<string>("NETWORK_LIVE_SSH_PRIVATE_KEY_B64"),
          "base64",
        ),
        hostVerifier: (key: Buffer) =>
          verifyNetworkHostKey(
            key,
            this.config.getOrThrow<string>("NETWORK_LIVE_SSH_HOST_KEY"),
          ),
        algorithms: { serverHostKey: ["ssh-ed25519"] },
        readyTimeout: 15_000,
        keepaliveInterval: 15_000,
        keepaliveCountMax: 3,
      },
      { keepAlive: true, maxSockets: 8 },
    );
    return this.agent;
  }
  async call(
    id: string,
    action: RuntimeAction,
    data: Record<string, unknown> = {},
  ): Promise<RuntimeReply> {
    if (!this.ready()) throw new NetworkAgentError("disabled");
    const url = new URL(
      this.config.get<string>("NETWORK_LIVE_AGENT_URL") ??
        "http://127.0.0.1:5081",
    );
    if (
      url.protocol !== "http:" ||
      !LOOPBACK.includes(url.hostname) ||
      url.username ||
      url.password
    )
      throw new NetworkAgentError("disabled");
    const body = JSON.stringify({ id, action, ...data });
    return new Promise<RuntimeReply>((resolve, reject) => {
      const fail = (error: unknown) => {
        if (error instanceof NetworkAgentError) return reject(error);
        this.logger.warn(
          `Lab worker ${action} failed: ${error instanceof Error ? error.message : "unknown"}`,
        );
        reject(new NetworkAgentError("unreachable"));
      };
      const req = request(
        new URL("/session", url),
        {
          method: "POST",
          agent: this.config.get("NETWORK_LIVE_SSH_HOST")
            ? this.sshAgent()
            : undefined,
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(body),
            Authorization: `Bearer ${this.config.getOrThrow<string>("NETWORK_LIVE_AGENT_TOKEN")}`,
          },
        },
        (response) => {
          let output = "";
          response.setEncoding("utf8");
          response.on("data", (chunk: string) => {
            output += chunk;
            if (output.length > 2_000_000)
              req.destroy(new Error("Response too large"));
          });
          response.on("end", () => {
            let parsed: unknown;
            try {
              parsed = JSON.parse(output);
            } catch {
              return fail(new Error(`Invalid response (${response.statusCode})`));
            }
            if (response.statusCode === 200)
              return resolve(parsed as RuntimeReply);
            const code = (parsed as { error?: unknown })?.error;
            if (
              typeof code === "string" &&
              (AGENT_CODES as readonly string[]).includes(code)
            )
              return fail(
                new NetworkAgentError(code as AgentCode, response.statusCode),
              );
            fail(new Error(`Worker status ${response.statusCode}`));
          });
          response.on("error", fail);
        },
      );
      const timer = setTimeout(
        () => req.destroy(new Error("Agent timeout")),
        ACTION_TIMEOUT_MS[action],
      );
      req.on("close", () => clearTimeout(timer));
      req.on("error", fail);
      req.end(body);
    });
  }
}
