import {
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, timingSafeEqual } from "node:crypto";
import { request } from "node:http";
import { HTTPAgent } from "ssh2";

export type RuntimeReply = {
  output?: string;
  passed?: boolean;
  score?: number;
  state?: string;
  templates?: unknown[];
  protocol?: number;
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

@Injectable()
export class NetworkLiveRuntime implements OnModuleDestroy {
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
    action: string,
    data: Record<string, unknown> = {},
  ): Promise<RuntimeReply> {
    if (!this.ready())
      throw new ServiceUnavailableException(
        "تشغيل Cisco لم يُفعّل في هذه البيئة بعد",
      );
    const url = new URL(
      this.config.get<string>("NETWORK_LIVE_AGENT_URL") ??
        "http://127.0.0.1:5081",
    );
    if (
      url.protocol !== "http:" ||
      !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      url.username ||
      url.password
    )
      throw new ServiceUnavailableException(
        "عنوان مشغّل Cisco يجب أن يكون محليًا أو داخل اتصال SSH الخاص",
      );
    try {
      const body = JSON.stringify({ id, action, ...data });
      return await new Promise<RuntimeReply>((resolve, reject) => {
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
            response.on("data", (chunk) => {
              output += chunk;
              if (Buffer.byteLength(output) > 2_000_000)
                req.destroy(new Error("Response too large"));
            });
            response.on("end", () => {
              if (response.statusCode !== 200)
                return reject(new Error("Agent unavailable"));
              try {
                resolve(JSON.parse(output) as RuntimeReply);
              } catch {
                reject(new Error("Invalid response"));
              }
            });
            response.on("error", reject);
          },
        );
        const timer = setTimeout(
          () => req.destroy(new Error("Agent timeout")),
          ["start", "reset"].includes(action) ? 150_000 : 30_000,
        );
        req.on("close", () => clearTimeout(timer));
        req.on("error", reject);
        req.end(body);
      });
    } catch {
      throw new ServiceUnavailableException(
        "تعذّر الاتصال بمشغّل الشبكات؛ تحقق من الخدمة واتصال SSH الخاص",
      );
    }
  }
}
