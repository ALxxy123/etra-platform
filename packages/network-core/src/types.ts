export type DeviceKind = "pc" | "switch" | "router";
export type CliMode = "user" | "privileged" | "config" | "interface" | "vlan";
export interface CliSession {
  mode: CliMode;
  interface?: string;
  vlan?: number;
}
export interface Port {
  name: string;
  adminUp: boolean;
  mode: "access" | "trunk" | "routed";
  accessVlan: number;
  nativeVlan: number;
  allowedVlans: number[] | "all";
  ip?: string;
  mask?: string;
  description: string;
  rx: number;
  tx: number;
}
export interface DeviceConfig {
  hostname: string;
  ports: Record<string, Port>;
  vlans: Record<string, string>;
  gateway?: string;
}
export interface Device extends DeviceConfig {
  id: string;
  kind: DeviceKind;
  mac: string;
  x: number;
  y: number;
  startup: DeviceConfig;
  macTable: { vlan: number; mac: string; port: string }[];
}
export interface Endpoint {
  device: string;
  port: string;
}
export interface Link {
  id: string;
  a: Endpoint;
  b: Endpoint;
}
export interface NetworkState {
  devices: Record<string, Device>;
  links: Link[];
}
export interface Hop extends Endpoint {
  vlan?: number;
}
export interface ConnectivityResult {
  success: boolean;
  reason: string;
  path: Hop[];
}
export interface CliResult {
  output: string;
  prompt: string;
  ok: boolean;
  changed: boolean;
}
export interface Check {
  id: string;
  label: string;
  passed: boolean;
}
export interface Evaluation {
  score: number;
  passed: boolean;
  checks: Check[];
}
export interface Scenario {
  id: string;
  title: string;
  description: string;
  difficulty: string;
  minutes: number;
  objectives: string[];
  hints: string[];
  commandReference?: { title: string; syntax: string; description: string }[];
}
export interface AttemptView {
  id: string;
  scenarioId: string;
  revision: number;
  generation: number;
  state: NetworkState;
  sessions: Record<string, CliSession>;
  status: "active" | "submitted";
  evaluation?: Evaluation;
  startedAt: string;
  scenario?: Scenario;
}
export interface Attempt extends AttemptView {
  userId: string;
  events: SimulationEvent[];
  definition?: import('./authoring').LabDefinition;
}
export interface SimulationEvent {
  sequence: number;
  type: "start" | "command" | "reset" | "submit";
  at: string;
  deviceId?: string;
  command?: string;
  ok?: boolean;
  generation: number;
}
export interface CommandResponse {
  attempt: AttemptView;
  result: CliResult;
}
export interface SimulatorClient {
  scenarios(): Promise<Scenario[]>;
  create(scenarioId: string): Promise<AttemptView>;
  get(id: string): Promise<AttemptView>;
  list(): Promise<AttemptView[]>;
  command(
    id: string,
    deviceId: string,
    command: string,
    revision: number,
  ): Promise<CommandResponse>;
  reset(id: string, revision: number): Promise<AttemptView>;
  submit(id: string, revision: number): Promise<AttemptView>;
  events(id: string): Promise<SimulationEvent[]>;
  verify(id: string): Promise<Verification>;
}
export interface Verification {
  attemptId: string;
  verified: boolean;
  status: AttemptView["status"];
  evaluation?: Evaluation;
}
