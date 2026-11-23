import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

@Injectable()
export class NetworkLiveRuntime {
  constructor(private readonly config: ConfigService) {}
  ready() {
    return (
      this.config.get("NETWORK_LIVE_ENABLED") === "true" &&
      !!this.config.get("NETWORK_LIVE_AGENT_TOKEN") &&
      !!this.config.get("NETWORK_LIVE_AGENT_URL")
    );
  }
  async call(id: string, action: string, data: Record<string, unknown> = {}) {
    if (!this.ready())
      throw new ServiceUnavailableException(
        "تشغيل Cisco لم يُفعّل في هذه البيئة بعد",
      );
    const url = new URL(
      this.config.getOrThrow<string>("NETWORK_LIVE_AGENT_URL"),
    );
    // Agent must be local or reached through an authenticated SSH tunnel.
    if (
      url.protocol !== "http:" ||
      !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
    )
      throw new ServiceUnavailableException(
        "عنوان مشغّل Cisco يجب أن يكون محليًا",
      );
    try {
      const response = await fetch(new URL("/session", url), {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.config.getOrThrow("NETWORK_LIVE_AGENT_TOKEN")}`,
        },
        body: JSON.stringify({ id, action, ...data }),
        signal: AbortSignal.timeout(150_000),
      });
      if (!response.ok) throw new Error("agent rejected");
      return (await response.json()) as {
        output?: string;
        passed?: boolean;
        score?: number;
        state?: string;
      };
    } catch {
      throw new ServiceUnavailableException(
        "تعذّر تنفيذ طلب Cisco. أعد المحاولة أو تواصل مع المشرف",
      );
    }
  }
}
