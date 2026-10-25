import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { createSimulatorClient, type LabTransport } from "@etra/network-core";
import { NetworkSimulator } from "@etra/network-ui";
import { backendGet, backendPost } from "../lib/backendClient";

export function StudentNetworkLabs() {
  const [params] = useSearchParams();
  const courseId = params.get("courseId") ?? undefined;
  const client = useMemo(() => {
    const request: LabTransport = (method, path, body) =>
      method === "GET" ? backendGet(path) : backendPost(path, body);
    return createSimulatorClient(request, courseId);
  }, [courseId]);
  return <NetworkSimulator client={client} />;
}
