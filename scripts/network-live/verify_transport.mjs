// Run on an authorized operator machine with a private env file, never in CI logs.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
const require = createRequire(
  new URL("../../apps/api/package.json", import.meta.url),
);
require("reflect-metadata");
const { ConfigService } = require("@nestjs/config");
const { Client } = require("ssh2");
const {
  NetworkLiveRuntime,
} = require("../../apps/api/dist/modules/network-labs/network-live.runtime.js");
if (!process.env.NETWORK_LIVE_SETTINGS_FILE)
  throw new Error(
    "Set NETWORK_LIVE_SETTINGS_FILE to a private operator-only env file",
  );
const settings = Object.fromEntries(
  readFileSync(process.env.NETWORK_LIVE_SETTINGS_FILE, "utf8")
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const index = line.indexOf("=");
      return [line.slice(0, index), line.slice(index + 1)];
    }),
);
const runtime = new NetworkLiveRuntime(new ConfigService(settings));
const id = randomUUID();
try {
  const health = await runtime.call("", "health");
  if (health.protocol !== 2) throw new Error("Agent protocol mismatch");
  const { templates } = await runtime.call("", "catalog");
  const template = templates.find(
    (t) => t.id === "vlan-connectivity" && t.version === "1.0.0",
  );
  if (
    !template ||
    JSON.stringify(template).includes("startup") ||
    JSON.stringify(template).includes("checks")
  )
    throw new Error("Public catalog invalid");
  console.log(
    "PASS: private SSH transport, pinned host key and public catalog",
  );
  const badHost = new NetworkLiveRuntime(
    new ConfigService({
      ...settings,
      NETWORK_LIVE_SSH_HOST_KEY: "SHA256:" + "A".repeat(43),
    }),
  );
  let rejected = false;
  try {
    await badHost.call("", "health");
  } catch {
    rejected = true;
  } finally {
    badHost.onModuleDestroy();
  }
  if (!rejected) throw new Error("Host key mismatch was accepted");
  console.log("PASS: mismatched server identity rejected");
  if (process.argv.includes("--real")) {
    await runtime.call(id, "start", {
      templateId: template.id,
      templateVersion: template.version,
      templateDigest: template.digest,
    });
    for (const node of template.nodes) {
      const result = await runtime.call(id, "command", {
        node: node.id,
        command: "show version",
      });
      if (!result.output.includes("Version 17.12.1"))
        throw new Error("Unexpected Cisco version");
    }
    if ((await runtime.call(id, "submit")).passed)
      throw new Error("Initial state already solved");
    for (const command of [
      "configure terminal",
      "interface Ethernet0/2",
      "switchport access vlan 10",
      "end",
      "write memory",
    ])
      await runtime.call(id, "command", { node: "sw1", command });
    let passed = false;
    for (let i = 0; i < 8; i++) {
      if ((await runtime.call(id, "submit")).passed) {
        passed = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    if (!passed) throw new Error("Saved solution failed");
    await runtime.call(id, "reset");
    if ((await runtime.call(id, "submit")).passed)
      throw new Error("Reset did not restore baseline");
    console.log(
      "PASS: catalog -> isolated Cisco -> saved solution -> grading -> reset over SSH",
    );
  }
} finally {
  if (process.argv.includes("--real")) await runtime.call(id, "stop");
  runtime.onModuleDestroy();
}
// This key must not permit shell access or forwarding to any other host service.
const client = new Client();
await new Promise((resolve, reject) => {
  client
    .on("error", reject)
    .on("ready", () => {
      client.exec("id", (error, stream) => {
        if (!error) {
          stream.close();
          client.end();
          reject(new Error("Restricted key allowed command execution"));
          return;
        }
        client.forwardOut(
          "127.0.0.1",
          0,
          "127.0.0.1",
          22,
          (forwardError, channel) => {
            if (!forwardError) {
              channel.close();
              client.end();
              reject(new Error("Restricted key allowed unrelated forwarding"));
              return;
            }
            client.end();
            resolve();
          },
        );
      });
    })
    .connect({
      host: settings.NETWORK_LIVE_SSH_HOST,
      port: Number(settings.NETWORK_LIVE_SSH_PORT),
      username: settings.NETWORK_LIVE_SSH_USER,
      privateKey: Buffer.from(
        settings.NETWORK_LIVE_SSH_PRIVATE_KEY_B64,
        "base64",
      ),
      hostVerifier: (key) =>
        require("../../apps/api/dist/modules/network-labs/network-live.runtime.js").verifyNetworkHostKey(
          key,
          settings.NETWORK_LIVE_SSH_HOST_KEY,
        ),
      algorithms: { serverHostKey: ["ssh-ed25519"] },
      readyTimeout: 15000,
    });
});
console.log("PASS: platform key cannot execute commands or forward to SSH");
