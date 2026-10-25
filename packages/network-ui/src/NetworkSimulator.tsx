import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  applyNodeChanges,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  prompt,
  linkUp,
  type AttemptView,
  type CliResult,
  type Device,
  type Scenario,
  type SimulatorClient,
} from "@etra/network-core";
import { DeviceTerminal } from "./Terminal";
import "@xyflow/react/dist/style.css";
import "./style.css";

export interface NetworkSimulatorProps {
  client: SimulatorClient;
  standalone?: boolean;
  onEvent?: (event: {
    type: "attempt.started" | "attempt.reset" | "attempt.submitted";
    attemptId: string;
  }) => void;
}
function DeviceIcon({ kind }: { kind: Device["kind"] }) {
  return (
    <svg
      width="38"
      height="38"
      viewBox="0 0 40 40"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      {kind === "pc" ? (
        <>
          <rect x="5" y="5" width="30" height="23" rx="3" />
          <path d="M20 28v7m-8 0h16M9 23h22" />
        </>
      ) : kind === "switch" ? (
        <>
          <rect x="3" y="11" width="34" height="19" rx="4" />
          <path d="M8 18h4m4 0h4m4 0h4m4 0h1M8 24h4m4 0h4m4 0h4m4 0h1M11 6h18m-3-3 3 3-3 3" />
        </>
      ) : (
        <>
          <ellipse cx="20" cy="20" rx="17" ry="13" />
          <path d="m8 20 7-5m-7 5 7 5m17-5-7-5m7 5-7 5m-10-5h10" />
        </>
      )}
    </svg>
  );
}
type DeviceNode = Node<
  { device: Device; selectedDevice: boolean; online: boolean },
  "device"
>;
function DeviceCard({ data }: NodeProps<DeviceNode>) {
  const d = data.device;
  return (
    <div
      className={`etra-lab-device ${data.selectedDevice ? "is-selected" : ""}`}
    >
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <span className={`etra-lab-device-icon ${d.kind}`}>
        <DeviceIcon kind={d.kind} />
      </span>
      <strong>
        <bdi>{d.hostname}</bdi>
      </strong>
      <span className="etra-lab-device-type">
        <bdi>{d.kind.toUpperCase()}</bdi>{" "}
        <i className={data.online ? "up" : "down"} />
      </span>
      <small>
        <bdi>
          {d.kind === "pc"
            ? d.ports.Ethernet0?.ip
            : d.kind === "router"
              ? "Connected routing"
              : "Layer 2 switching"}
        </bdi>
      </small>
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </div>
  );
}
const nodeTypes = { device: DeviceCard };
function BidiText({ text }: { text: string }) {
  return (
    <>
      {text
        .split(
          /([A-Za-z][A-Za-z0-9./_-]*(?: [A-Za-z0-9][A-Za-z0-9./_-]*)*|[0-9]+(?:[./][0-9]+)*)/g,
        )
        .map((part, i) =>
          /[A-Za-z0-9]/.test(part) ? <bdi key={i}>{part}</bdi> : part,
        )}
    </>
  );
}
export function NetworkSimulator({
  client,
  standalone = false,
  onEvent,
}: NetworkSimulatorProps) {
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [scenarioId, setScenarioId] = useState("vlan");
  const [attempt, setAttempt] = useState<AttemptView>();
  const current = useRef<AttemptView | undefined>(undefined);
  current.current = attempt;
  const [deviceId, setDeviceId] = useState("sw1");
  const [nodes, setNodes] = useState<DeviceNode[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [commandBusy, setCommandBusy] = useState(false);
  const commandBusyRef = useRef(false);
  const busyRef = useRef(false);
  const [hints, setHints] = useState(0);
  const [reference, setReference] = useState(false);
  const [history, setHistory] = useState<AttemptView[]>([]);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [submitConfirm, setSubmitConfirm] = useState(false);
  const action = useCallback(async (fn: () => Promise<void>) => {
    if (busyRef.current || commandBusyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر الاتصال بالخادم");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    let alive = true;
    void Promise.all([client.scenarios(), client.list()])
      .then(([s, h]) => {
        if (alive) {
          setScenarios(s);
          setScenarioId(s[0]?.id ?? 'vlan');
          setHistory(h);
        }
      })
      .catch((e) => {
        if (alive)
          setError(e instanceof Error ? e.message : "تعذر تحميل المختبر");
      });
    return () => {
      alive = false;
    };
  }, [client]);
  useEffect(() => {
    if (!attempt) return;
    setNodes((previous) =>
      Object.values(attempt.state.devices).map((d) => ({
        id: d.id,
        type: "device",
        position: previous.find((n) => n.id === d.id)?.position ?? {
          x: d.x,
          y: d.y,
        },
        data: {
          device: d,
          selectedDevice: d.id === deviceId,
          online: Object.values(d.ports).some((p) =>
            linkUp(attempt.state, d.id, p.name),
          ),
        },
      })),
    );
  }, [attempt, deviceId]);
  const scenario = attempt?.scenario ?? scenarios.find(
    (s) => s.id === (attempt?.scenarioId ?? scenarioId),
  );
  const device = attempt?.state.devices[deviceId];
  const edges = useMemo(
    () =>
      attempt?.state.links.map((l) => {
        const up = linkUp(attempt.state, l.a.device, l.a.port);
        return {
          id: l.id,
          source: l.a.device,
          target: l.b.device,
          type: "smoothstep",
          label: `${l.a.port.replace("GigabitEthernet", "Gi")} ↔ ${l.b.port.replace("GigabitEthernet", "Gi")}`,
          animated: up,
          style: {
            stroke: up ? "#8e7abf" : "#e35e6b",
            strokeWidth: 2,
            strokeDasharray: up ? undefined : "5 5",
          },
          labelStyle: { fontSize: 10, fill: "#655c7d" },
          labelBgStyle: { fill: "#fcfbff" },
        };
      }) ?? [],
    [attempt],
  );
  const start = () =>
    action(async () => {
      const a = await client.create(scenarioId);
      current.current = a;
      setAttempt(a);
      setDeviceId(a.state.devices.sw1 ? 'sw1' : Object.keys(a.state.devices)[0] ?? '');
      setNodes([]);
      setHints(0);
      onEvent?.({ type: "attempt.started", attemptId: a.id });
    });
  const command = async (line: string): Promise<CliResult> => {
    const a = current.current;
    if (!a || a.status === "submitted")
      throw new Error("ابدأ محاولة جديدة للكتابة");
    commandBusyRef.current = true;
    setCommandBusy(true);
    try {
      const response = await client.command(a.id, deviceId, line, a.revision);
      current.current = response.attempt;
      setAttempt(response.attempt);
      return response.result;
    } catch (e) {
      const fresh = await client.get(a.id);
      current.current = fresh;
      setAttempt(fresh);
      throw e;
    } finally {
      commandBusyRef.current = false;
      setCommandBusy(false);
    }
  };
  const mutate = (kind: "reset" | "submit") =>
    action(async () => {
      const a = current.current;
      if (!a) return;
      try {
        const next = await client[kind](a.id, a.revision);
        current.current = next;
        setAttempt(next);
        onEvent?.({
          type: kind === "reset" ? "attempt.reset" : "attempt.submitted",
          attemptId: a.id,
        });
        if (kind === "reset") setHints(0);
        setHistory(await client.list());
      } catch (e) {
        const fresh = await client.get(a.id);
        current.current = fresh;
        setAttempt(fresh);
        throw e;
      } finally {
        setResetConfirm(false);
        setSubmitConfirm(false);
      }
    });
  const terminalsDisabled = busy || attempt?.status === "submitted";
  return (
    <section className="etra-lab" dir="rtl" aria-label="محاكي شبكات إترا">
      <header className="etra-lab-header">
        <div>
          <span className="etra-lab-eyebrow">مختبرات إترا / الشبكات</span>
          <h1>شبكتك. أوامرك. تجربتك.</h1>
          <p>ابنِ فهمك للشبكات من خلال مختبر عملي، خطوة بخطوة.</p>
        </div>
        <div className="etra-lab-mark">
          <span>إترا</span>
          <small>
            <bdi>NETWORK LAB</bdi>
          </small>
        </div>
      </header>
      <div className="etra-lab-topline">
        <span>
          <i className="etra-lab-led" />{" "}
          {standalone ? "تجربة محلية · نتائج تدريبية" : "مختبر متصل بحسابك"}
        </span>
        <span>
          {scenarios.length.toLocaleString('ar-SA')} سيناريوهات <span className="etra-lab-dot">•</span> محاكاة مبرمجة
        </span>
      </div>
      {error && (
        <div className="etra-lab-error" role="alert">
          {error}{" "}
          <button
            onClick={() =>
              action(async () => {
                if (attempt) setAttempt(await client.get(attempt.id));
                else {
                  setScenarios(await client.scenarios());
                  setHistory(await client.list());
                }
              })
            }
          >
            إعادة الاتصال
          </button>
        </div>
      )}
      {!attempt ? (
        <div className="etra-lab-welcome">
          <div className="etra-lab-section-heading">
            <h2>اختر نقطة البداية</h2>
            <span>مختبرات قصيرة، مهارات مترابطة</span>
          </div>
          <div className="etra-lab-scenarios">
            {scenarios.map((s, index) => (
              <button
                key={s.id}
                className={`etra-lab-scenario ${scenarioId === s.id ? "selected" : ""}`}
                onClick={() => setScenarioId(s.id)}
              >
                <div>
                  <span className="etra-lab-number">0{index + 1}</span>
                  <span>
                    {s.difficulty} · {s.minutes} دقيقة
                  </span>
                </div>
                <h3>
                  <BidiText text={s.title} />
                </h3>
                <p>
                  <BidiText text={s.description} />
                </p>
                <span className="etra-lab-scenario-select">
                  {scenarioId === s.id
                    ? "المختبر المحدد ✓"
                    : "اختيار المختبر ←"}
                </span>
              </button>
            ))}
          </div>
          <div className="etra-lab-start">
            <p>
              اضغط على الجهاز لفتح بياناته والطرفية. الأوامر تغيّر حالة الشبكة
              مباشرة.
            </p>
            <button
              className="etra-lab-primary"
              disabled={busy || !scenarios.length}
              onClick={start}
            >
              {busy ? "جارٍ تجهيز المختبر…" : "ابدأ المختبر ←"}
            </button>
          </div>
          {!!history.length && (
            <div className="etra-lab-history">
              <h3>محاولاتك السابقة</h3>
              {history.slice(0, 8).map((a) => (
                <button
                  key={a.id}
                  onClick={() =>
                    action(async () => {
                      setAttempt(await client.get(a.id));
                      setScenarioId(a.scenarioId);
                      setNodes([]);
                      setDeviceId(a.state.devices.sw1 ? 'sw1' : Object.keys(a.state.devices)[0] ?? '');
                      setHints(0);
                    })
                  }
                >
                  <span>
                    {a.scenario?.title ?? scenarios.find((s) => s.id === a.scenarioId)?.title}
                  </span>
                  <span>
                    {a.status === "active"
                      ? "استئناف ←"
                      : `${a.evaluation?.score ?? 0}% · عرض النتيجة`}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="etra-lab-toolbar">
            <div>
              <span className="etra-lab-eyebrow">
                المختبر{" "}
                {scenarios.findIndex((s) => s.id === attempt.scenarioId) + 1} /
                {scenarios.length.toLocaleString('ar-SA')}
              </span>
              <h2>
                <BidiText text={scenario?.title ?? ""} />
              </h2>
            </div>
            <div>
              <button
                disabled={busy || commandBusy}
                onClick={() => {
                  setAttempt(undefined);
                  setNodes([]);
                  void client
                    .list()
                    .then(setHistory)
                    .catch((e) =>
                      setError(
                        e instanceof Error ? e.message : "تعذر تحميل المحاولات",
                      ),
                    );
                }}
              >
                المختبرات
              </button>
              <button
                disabled={busy || commandBusy || attempt.status === "submitted"}
                onClick={() => setResetConfirm(true)}
              >
                إعادة الضبط
              </button>
              <button
                className="etra-lab-primary"
                disabled={busy || commandBusy || attempt.status === "submitted"}
                onClick={() => setSubmitConfirm(true)}
              >
                تقييم وتسليم الحل ✓
              </button>
            </div>
          </div>
          {(resetConfirm || submitConfirm) && (
            <div
              className="etra-lab-confirm"
              role="alertdialog"
              aria-label={resetConfirm ? "تأكيد إعادة الضبط" : "تأكيد التسليم"}
            >
              <p>
                {resetConfirm
                  ? "ستعود الأجهزة إلى إعدادات السيناريو الأولية، ويبقى سجل المحاولة محفوظًا."
                  : "سيُقيّم الخادم الحالة الحالية ويغلق المحاولة. يمكنك بدء محاولة جديدة بعد التسليم."}
              </p>
              <button
                className="etra-lab-primary"
                disabled={busy}
                onClick={() => mutate(resetConfirm ? "reset" : "submit")}
              >
                تأكيد
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  setResetConfirm(false);
                  setSubmitConfirm(false);
                }}
              >
                إلغاء
              </button>
            </div>
          )}
          <div className="etra-lab-workspace">
            <main className="etra-lab-canvas-panel">
              <div className="etra-lab-panel-title">
                <span>
                  مخطط الشبكة <bdi>Topology</bdi>
                </span>
                <small>
                  <i className="up" /> رابط نشط <i className="down" /> رابط
                  متوقف
                </small>
              </div>
              <div className="etra-lab-canvas" dir="ltr">
                <ReactFlow
                  nodes={nodes}
                  edges={edges}
                  nodeTypes={nodeTypes}
                  fitView
                  fitViewOptions={{ padding: 0.18, minZoom: 0.1 }}
                  minZoom={0.1}
                  maxZoom={1.8}
                  nodesConnectable={false}
                  deleteKeyCode={null}
                  onNodesChange={(changes) =>
                    setNodes((n) => applyNodeChanges(changes, n))
                  }
                  onNodeClick={(_, node) => {
                    if (!commandBusyRef.current && !busyRef.current)
                      setDeviceId(node.id);
                  }}
                  proOptions={{ hideAttribution: false }}
                >
                  <Background color="#ded6ee" gap={22} size={1.2} />
                  <Controls showInteractive={false} />
                </ReactFlow>
              </div>
              <div className="etra-lab-device-tabs" aria-label="الأجهزة">
                {Object.values(attempt.state.devices)
                  .sort((a, b) => a.id.localeCompare(b.id))
                  .map((d) => (
                    <button
                      key={d.id}
                      disabled={busy || commandBusy}
                      aria-pressed={d.id === deviceId}
                      onClick={() => setDeviceId(d.id)}
                    >
                      <bdi>{d.hostname}</bdi>
                    </button>
                  ))}
              </div>
            </main>
            <aside className="etra-lab-task-panel">
              <span className="etra-lab-eyebrow">مهمتك اليوم</span>
              <p>
                <BidiText text={scenario?.description ?? ""} />
              </p>
              <ol>
                {scenario?.objectives.map((o) => (
                  <li key={o}>
                    <BidiText text={o} />
                  </li>
                ))}
              </ol>
              <button
                className="etra-lab-hint"
                disabled={hints >= (scenario?.hints.length ?? 0)}
                onClick={() => setHints((h) => h + 1)}
              >
                تلميح تدريجي ◇{" "}
                <span>
                  {hints}/{scenario?.hints.length}
                </span>
              </button>
              {scenario?.hints.slice(0, hints).map((h) => (
                <p className="etra-lab-hint-text" key={h}>
                  <BidiText text={h} />
                </p>
              ))}
              <button
                className="etra-lab-reference-button"
                onClick={() => setReference((v) => !v)}
                aria-expanded={reference}
              >
                مرجع الأوامر {reference ? "−" : "+"}
              </button>
              {reference && (
                <div className="etra-lab-reference" dir="ltr">
                  <code>
                    enable
                    <br />
                    configure terminal
                    <br />
                    interface gi0/1
                    <br />
                    show vlan brief
                    <br />
                    show interfaces status
                    <br />
                    show interfaces trunk
                    <br />
                    show running-config
                    <br />
                    ping 192.168.10.20
                    <br />
                    copy running-config startup-config
                    <br />? (mode help)
                  </code>
                  {scenario?.commandReference?.map(c=><div key={c.syntax}><strong dir="rtl">{c.title}</strong><br/><code>{c.syntax}</code><p dir="rtl">{c.description}</p></div>)}
                </div>
              )}
            </aside>
          </div>
          {device && (
            <div className="etra-lab-console-row">
              <div className="etra-lab-device-details">
                <span className="etra-lab-eyebrow">الجهاز المحدد</span>
                <div>
                  <DeviceIcon kind={device.kind} />
                  <h3>
                    <bdi>{device.hostname}</bdi>
                  </h3>
                </div>
                <dl>
                  <dt>النوع</dt>
                  <dd>
                    <bdi>{device.kind.toUpperCase()}</bdi>
                  </dd>
                  <dt>عنوان MAC</dt>
                  <dd>
                    <bdi>{device.mac}</bdi>
                  </dd>
                  <dt>وضع الطرفية</dt>
                  <dd>
                    <bdi>{attempt.sessions[device.id]?.mode}</bdi>
                  </dd>
                </dl>
                <div className="etra-lab-ports">
                  {Object.values(device.ports).map((p) => (
                    <div key={p.name}>
                      <i
                        className={
                          linkUp(attempt.state, device.id, p.name)
                            ? "up"
                            : "down"
                        }
                      />
                      <bdi>{p.name.replace("GigabitEthernet", "Gi")}</bdi>
                      <bdi>
                        {p.ip ??
                          (p.mode === "trunk"
                            ? "Trunk"
                            : p.mode === "routed"
                              ? "Routed"
                              : `VLAN ${p.accessVlan}`)}
                      </bdi>
                    </div>
                  ))}
                </div>
              </div>
              <DeviceTerminal
                key={`${attempt.id}:${attempt.generation}:${deviceId}`}
                deviceId={deviceId}
                prompt={prompt(
                  device,
                  attempt.sessions[device.id] ?? { mode: "user" },
                )}
                onCommand={command}
                disabled={!!terminalsDisabled}
              />
            </div>
          )}
          {attempt.evaluation && (
            <div
              className={`etra-lab-result ${attempt.evaluation.passed ? "passed" : ""}`}
              role="status"
            >
              <div>
                <span className="etra-lab-score">
                  {attempt.evaluation.score}%
                </span>
                <h2>
                  {attempt.evaluation.passed
                    ? "أنجزت المختبر بنجاح"
                    : "محاولة جيدة، بقيت خطوات"}
                </h2>
                <p>
                  نتيجة محسوبة ومحفوظة على الخادم. ابدأ محاولة جديدة للتدرب مرة
                  أخرى.
                </p>
              </div>
              <ul>
                {attempt.evaluation.checks.map((c) => (
                  <li key={c.id}>
                    <span>{c.passed ? "✓" : "○"}</span>{" "}
                    <BidiText text={c.label} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      <footer className="etra-lab-footer">
        <span>
          محاكاة تعليمية لأوامر Cisco-like ضمن نطاق محدد. اكتب <bdi>?</bdi> لعرض
          الأوامر المتاحة.
        </span>
        <span>
          <bdi>
            {attempt
              ? `Revision ${attempt.revision}`
              : "ETRA Network Simulator v1"}
          </bdi>
        </span>
      </footer>
    </section>
  );
}
