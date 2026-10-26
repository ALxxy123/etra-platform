import { useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ConnectionMode,
  type Connection,
  type NodeProps,
  type Node,
} from "@xyflow/react";
import {
  blueprintOf,
  device,
  CLI_HELP,
  type DeviceBlueprint,
  type LabDefinition,
  type LabGoal,
  type ReferenceCommand,
  vlanList,
} from "@etra/network-core";
import "@xyflow/react/dist/style.css";
import "./studio.css";

type BlueprintNode = Node<{ blueprint: DeviceBlueprint }, "blueprint">;
function BlueprintCard({ data }: NodeProps<BlueprintNode>) {
  const d = data.blueprint;
  return (
    <div className="lab-builder-device">
      <strong>
        <bdi>{d.hostname}</bdi>
      </strong>
      <small>
        <bdi>{d.kind.toUpperCase()}</bdi>
      </small>
      {d.ports.map((p, i) => (
        <div className="lab-builder-port" key={p.name}>
          <bdi>{p.name.replace("GigabitEthernet", "Gi")}</bdi>
          <span>{p.adminUp ? "●" : "○"}</span>
          <Handle
            type="source"
            id={p.name}
            position={Position.Right}
            style={{ top: 64 + i * 22 }}
          />
        </div>
      ))}
    </div>
  );
}
const nodeTypes = { blueprint: BlueprintCard };
export const GOAL_LABELS: Record<LabGoal["kind"], string> = {
  connectivity: "اتصال / عزل",
  saved: "حفظ الإعدادات",
  hostname: "اسم الجهاز",
  vlan: "وجود VLAN واسمها",
  portUp: "حالة المنفذ",
  accessVlan: "Access VLAN",
  trunk: "إعداد Trunk",
  ip: "عنوان IP وقناع الشبكة",
};
export function defaultGoal(
  kind: LabGoal["kind"],
  devices: DeviceBlueprint[],
  id: string,
): LabGoal {
  const d =
    devices.find((d) =>
      kind === "connectivity" || kind === "ip"
        ? d.kind === "pc"
        : d.kind === "switch",
    ) ?? devices[0];
  const base = { id, label: GOAL_LABELS[kind], deviceId: d?.id ?? "sw1" },
    p = d?.ports[0]?.name ?? "GigabitEthernet0/1";
  switch (kind) {
    case "connectivity":
      return {
        ...base,
        kind,
        targetDeviceId:
          devices.find((n) => n.id !== d?.id && n.kind !== "switch")?.id ??
          "pc2",
        expected: true,
      };
    case "saved":
      return { ...base, kind };
    case "hostname":
      return { ...base, kind, name: d?.hostname ?? "SW1" };
    case "vlan":
      return { ...base, kind, vlan: 10, name: "TRAINING" };
    case "portUp":
      return { ...base, kind, port: p, expected: true };
    case "accessVlan":
      return { ...base, kind, port: p, vlan: 10 };
    case "trunk":
      return { ...base, kind, port: p, allowed: [10, 20], nativeVlan: 1 };
    case "ip":
      return {
        ...base,
        kind,
        port: p,
        ip: d?.ports[0]?.ip ?? "192.168.10.10",
        mask: "255.255.255.0",
      };
  }
}
export function LabEditor({
  definition: lab,
  onChange,
  library,
}: {
  definition: LabDefinition;
  onChange: (next: LabDefinition) => void;
  library: ReferenceCommand[];
}) {
  const [tab, setTab] = useState("scenario"),
    [selected, setSelected] = useState(lab.devices[0]?.id ?? ""),
    [error, setError] = useState("");
  const [vlans, setVlans] = useState("");
  const update = (patch: Partial<LabDefinition>) =>
    onChange({ ...lab, ...patch });
  const d = lab.devices.find((d) => d.id === selected);
  useEffect(() => {
    setVlans(d?.vlans.map((v) => `${v.id} ${v.name}`).join("\n") ?? "");
  }, [selected, d?.vlans]);
  const updateDevice = (patch: Partial<DeviceBlueprint>) =>
    update({
      devices: lab.devices.map((n) =>
        n.id === selected ? { ...n, ...patch } : n,
      ),
    });
  const nodes: BlueprintNode[] = useMemo(
    () =>
      lab.devices.map((d) => ({
        id: d.id,
        type: "blueprint",
        position: { x: d.x, y: d.y },
        data: { blueprint: d },
      })),
    [lab.devices],
  );
  const edges = lab.links.map((l) => ({
    id: l.id,
    source: l.a.device,
    target: l.b.device,
    sourceHandle: l.a.port,
    targetHandle: l.b.port,
    label: `${l.a.port.replace("GigabitEthernet", "Gi")} ↔ ${l.b.port.replace("GigabitEthernet", "Gi")}`,
    type: "smoothstep",
  }));
  const unique = (prefix: string, ids: string[]) => {
    let n = 1;
    while (ids.includes(`${prefix}${n}`)) n++;
    return `${prefix}${n}`;
  };
  const addDevice = (kind: DeviceBlueprint["kind"]) => {
    const id = unique(
      kind === "switch" ? "sw" : kind === "router" ? "r" : "pc",
      lab.devices.map((d) => d.id),
    );
    const node = device(
      id,
      kind,
      70 + (lab.devices.length % 4) * 220,
      50 + Math.floor(lab.devices.length / 4) * 220,
      lab.devices.length + 1,
    );
    const next = blueprintOf({ devices: { [id]: node }, links: [] })[0];
    if (!next) return;
    update({ devices: [...lab.devices, next] });
    setSelected(id);
  };
  const connect = (c: Connection) => {
    if (
      !c.source ||
      !c.target ||
      !c.sourceHandle ||
      !c.targetHandle ||
      c.source === c.target
    ) {
      setError("اختر منفذين في جهازين مختلفين");
      return;
    }
    const a = { device: c.source, port: c.sourceHandle },
      b = { device: c.target, port: c.targetHandle };
    if (
      lab.links.some((l) =>
        [l.a, l.b].some(
          (e) =>
            (e.device === a.device && e.port === a.port) ||
            (e.device === b.device && e.port === b.port),
        ),
      )
    ) {
      setError("المنفذ مستخدم. احذف الكابل الحالي أولًا");
      return;
    }
    setError("");
    update({
      links: [
        ...lab.links,
        {
          id: unique(
            "link",
            lab.links.map((l) => l.id),
          ),
          a,
          b,
        },
      ],
    });
  };
  const setPort = (
    index: number,
    patch: Partial<DeviceBlueprint["ports"][number]>,
  ) =>
    d &&
    updateDevice({
      ports: d.ports.map((p, i) => (i === index ? { ...p, ...patch } : p)),
    });
  const setGoal = (index: number, patch: Partial<LabGoal>) =>
    update({
      goals: lab.goals.map((g, i) =>
        i === index ? ({ ...g, ...patch } as LabGoal) : g,
      ),
    });
  return (
    <div className="network-studio-editor" dir="rtl">
      <div className="network-studio-tabs" role="tablist">
        {(
          [
            ["scenario", "السيناريو"],
            ["topology", "الأجهزة والروابط"],
            ["goals", "شروط النجاح"],
            ["solution", "الحل المرجعي"],
            ["commands", "أوامر اللاب"],
          ] as const
        ).map(([id, label]) => (
          <button
            role="tab"
            aria-selected={tab === id}
            key={id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {error && (
        <p className="network-studio-error" role="alert">
          {error}
        </p>
      )}
      {tab === "scenario" && (
        <div className="network-studio-fields">
          <label>
            اسم اللاب
            <input
              value={lab.title}
              maxLength={100}
              onChange={(e) => update({ title: e.target.value })}
            />
          </label>
          <label>
            وصف السيناريو
            <textarea
              value={lab.description}
              rows={4}
              onChange={(e) => update({ description: e.target.value })}
            />
          </label>
          <div className="network-studio-grid">
            <label>
              المستوى
              <select
                value={lab.difficulty}
                onChange={(e) =>
                  update({
                    difficulty: e.target.value as LabDefinition["difficulty"],
                  })
                }
              >
                {["أساسي", "متوسط", "متقدم"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              المدة بالدقائق
              <input
                type="number"
                min={1}
                max={180}
                value={lab.minutes}
                onChange={(e) => update({ minutes: Number(e.target.value) })}
              />
            </label>
          </div>
          <label>
            الأهداف التعليمية · كل هدف في سطر
            <textarea
              rows={4}
              value={lab.objectives.join("\n")}
              onChange={(e) =>
                update({ objectives: e.target.value.split("\n") })
              }
            />
          </label>
          <label>
            التلميحات التدريجية · كل تلميح في سطر
            <textarea
              rows={4}
              value={lab.hints.join("\n")}
              onChange={(e) =>
                update({
                  hints: e.target.value ? e.target.value.split("\n") : [],
                })
              }
            />
          </label>
        </div>
      )}
      {tab === "topology" && (
        <>
          <div className="network-studio-toolbar">
            <span>أضف جهازًا، اسحبه، ثم صِل دوائر المنافذ.</span>
            {(["pc", "switch", "router"] as const).map((kind) => (
              <button
                key={kind}
                disabled={lab.devices.length >= 24}
                onClick={() => addDevice(kind)}
              >
                + <bdi>{kind.toUpperCase()}</bdi>
              </button>
            ))}
          </div>
          <div className="lab-builder-layout">
            <div className="lab-builder-canvas" dir="ltr">
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={nodeTypes}
                fitView
                minZoom={0.1}
                fitViewOptions={{ minZoom: 0.1, maxZoom: 1 }}
                connectionMode={ConnectionMode.Loose}
                onConnect={connect}
                onNodeClick={(_, n) => setSelected(n.id)}
                onNodesChange={(changes) => {
                  const positions = changes.filter(
                    (c) => c.type === "position",
                  );
                  if (positions.length)
                    update({
                      devices: lab.devices.map((d) => {
                        const c = positions.find((c) => c.id === d.id);
                        return c?.type === "position" && c.position
                          ? { ...d, x: c.position.x, y: c.position.y }
                          : d;
                      }),
                    });
                }}
                onEdgesDelete={(deleted) =>
                  update({
                    links: lab.links.filter(
                      (l) => !deleted.some((e) => e.id === l.id),
                    ),
                  })
                }
                deleteKeyCode={null}
              >
                <Background />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>
            <aside className="lab-builder-properties">
              {d ? (
                <>
                  <label>
                    الجهاز
                    <select
                      value={selected}
                      onChange={(e) => setSelected(e.target.value)}
                    >
                      {lab.devices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.hostname}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Hostname
                    <input
                      dir="ltr"
                      value={d.hostname}
                      onChange={(e) =>
                        updateDevice({ hostname: e.target.value })
                      }
                    />
                  </label>
                  {d.kind === "pc" && (
                    <label>
                      Default Gateway
                      <input
                        dir="ltr"
                        value={d.gateway ?? ""}
                        onChange={(e) =>
                          updateDevice({ gateway: e.target.value || undefined })
                        }
                      />
                    </label>
                  )}
                  <button
                    className="network-studio-danger"
                    disabled={lab.devices.length <= 2}
                    onClick={() => {
                      update({
                        devices: lab.devices.filter((n) => n.id !== selected),
                        links: lab.links.filter(
                          (l) =>
                            l.a.device !== selected && l.b.device !== selected,
                        ),
                      });
                      setSelected(
                        lab.devices.find((n) => n.id !== selected)?.id ?? "",
                      );
                    }}
                  >
                    حذف الجهاز وروابطه
                  </button>
                  {d.kind === "switch" && (
                    <details>
                      <summary>VLANs الأولية</summary>
                      <label>
                        رقم واسم VLAN · كل واحدة في سطر
                        <textarea
                          dir="ltr"
                          value={vlans}
                          onChange={(e) => setVlans(e.target.value)}
                        />
                      </label>
                      <button
                        onClick={() => {
                          const values = vlans
                            .split("\n")
                            .filter(Boolean)
                            .map((v) => {
                              const [id, ...rest] = v.trim().split(/\s+/);
                              return { id: Number(id), name: rest.join(" ") };
                            });
                          if (!values.some((v) => v.id === 1)) {
                            setError("أبقِ VLAN 1 ضمن القائمة");
                            return;
                          }
                          updateDevice({ vlans: values });
                        }}
                      >
                        تطبيق VLANs
                      </button>
                      <small>
                        الحالية:{" "}
                        <bdi>
                          {d.vlans.map((v) => `${v.id} ${v.name}`).join(", ")}
                        </bdi>
                      </small>
                    </details>
                  )}
                  <h4>المنافذ الأولية</h4>
                  {d.ports.map((p, i) => (
                    <details key={p.name} open={d.kind === "pc"}>
                      <summary>
                        <bdi>{p.name}</bdi> {p.adminUp ? "●" : "○"}
                      </summary>
                      <label>
                        حالة المنفذ
                        <select
                          value={String(p.adminUp)}
                          onChange={(e) =>
                            setPort(i, { adminUp: e.target.value === "true" })
                          }
                        >
                          <option value="true">مفعّل</option>
                          <option value="false">Shutdown</option>
                        </select>
                      </label>
                      {d.kind === "switch" ? (
                        <>
                          <label>
                            Mode
                            <select
                              value={p.mode}
                              onChange={(e) =>
                                setPort(i, {
                                  mode: e.target.value as "access" | "trunk",
                                })
                              }
                            >
                              <option>access</option>
                              <option>trunk</option>
                            </select>
                          </label>
                          <label>
                            Access VLAN
                            <input
                              type="number"
                              value={p.accessVlan}
                              onChange={(e) =>
                                setPort(i, {
                                  accessVlan: Number(e.target.value),
                                })
                              }
                            />
                          </label>
                          <label>
                            Native VLAN
                            <input
                              type="number"
                              value={p.nativeVlan}
                              onChange={(e) =>
                                setPort(i, {
                                  nativeVlan: Number(e.target.value),
                                })
                              }
                            />
                          </label>
                          <label>
                            Allowed VLANs
                            <input
                              dir="ltr"
                              defaultValue={
                                p.allowedVlans === "all"
                                  ? "all"
                                  : p.allowedVlans.join(",")
                              }
                              key={p.name + "allowed" + selected}
                              onBlur={(e) => {
                                const v = e.target.value.trim();
                                const parsed = v === "none" ? [] : vlanList(v);
                                if (v === "all" || parsed)
                                  setPort(i, {
                                    allowedVlans: v === "all" ? "all" : parsed!,
                                  });
                                else
                                  setError(
                                    "Allowed VLANs: استخدم all أو none أو قائمة مثل 10,20",
                                  );
                              }}
                            />
                          </label>
                        </>
                      ) : (
                        <>
                          <label>
                            IP Address
                            <input
                              dir="ltr"
                              value={p.ip ?? ""}
                              onChange={(e) =>
                                setPort(i, { ip: e.target.value || undefined })
                              }
                            />
                          </label>
                          <label>
                            Subnet Mask
                            <input
                              dir="ltr"
                              value={p.mask ?? ""}
                              onChange={(e) =>
                                setPort(i, {
                                  mask: e.target.value || undefined,
                                })
                              }
                            />
                          </label>
                        </>
                      )}
                      <label>
                        Description
                        <input
                          dir="ltr"
                          value={p.description}
                          onChange={(e) =>
                            setPort(i, { description: e.target.value })
                          }
                        />
                      </label>
                      {d.ports.length > 1 && (
                        <button
                          onClick={() => {
                            updateDevice({
                              ports: d.ports.filter((n) => n.name !== p.name),
                            });
                            update({
                              devices: lab.devices.map((n) =>
                                n.id === d.id
                                  ? {
                                      ...d,
                                      ports: d.ports.filter(
                                        (n) => n.name !== p.name,
                                      ),
                                    }
                                  : n,
                              ),
                              links: lab.links.filter(
                                (l) =>
                                  ![l.a, l.b].some(
                                    (e) =>
                                      e.device === d.id && e.port === p.name,
                                  ),
                              ),
                            });
                          }}
                        >
                          حذف المنفذ وكابله
                        </button>
                      )}
                    </details>
                  ))}
                  {d.kind !== "pc" && (
                    <button
                      disabled={d.ports.length >= 16}
                      onClick={() => {
                        let index = d.kind === "switch" ? 1 : 0;
                        while (
                          d.ports.some(
                            (p) => p.name === `GigabitEthernet0/${index}`,
                          )
                        )
                          index++;
                        updateDevice({
                          ports: [
                            ...d.ports,
                            {
                              name: `GigabitEthernet0/${index}`,
                              adminUp: true,
                              mode: d.kind === "switch" ? "access" : "routed",
                              accessVlan: 1,
                              nativeVlan: 1,
                              allowedVlans: "all",
                              description: "",
                            },
                          ],
                        });
                      }}
                    >
                      + إضافة منفذ
                    </button>
                  )}
                </>
              ) : (
                <p>اختر جهازًا لإعداد حالته الأولية.</p>
              )}
            </aside>
          </div>
          <div className="network-studio-links">
            <h4>الكابلات · {lab.links.length}</h4>
            {lab.links.map((l) => (
              <div key={l.id}>
                <bdi>
                  {l.a.device}/{l.a.port} ↔ {l.b.device}/{l.b.port}
                </bdi>
                <button
                  onClick={() =>
                    update({ links: lab.links.filter((n) => n.id !== l.id) })
                  }
                >
                  حذف الكابل
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {tab === "goals" && (
        <div className="network-studio-fields">
          <p>
            تقيَّم هذه الشروط من حالة المحاكاة على الخادم. اختر شروط IP والمنفذ
            لتقييد الحل عندما يلزم.
          </p>
          {lab.goals.map((g, i) => {
            const selectedDevice = lab.devices.find((d) => d.id === g.deviceId);
            return (
              <div className="network-studio-goal" key={g.id}>
                <label>
                  اسم الشرط
                  <input
                    value={g.label}
                    onChange={(e) => setGoal(i, { label: e.target.value })}
                  />
                </label>
                <div className="network-studio-grid">
                  <label>
                    نوع الشرط
                    <select
                      value={g.kind}
                      onChange={(e) =>
                        update({
                          goals: lab.goals.map((x, n) =>
                            n === i
                              ? {
                                  ...defaultGoal(
                                    e.target.value as LabGoal["kind"],
                                    lab.devices,
                                    g.id,
                                  ),
                                  label: g.label,
                                }
                              : x,
                          ),
                        })
                      }
                    >
                      {Object.entries(GOAL_LABELS).map(([v, t]) => (
                        <option key={v} value={v}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    الجهاز
                    <select
                      value={g.deviceId}
                      onChange={(e) =>
                        setGoal(i, {
                          deviceId: e.target.value,
                          ...("port" in g
                            ? {
                                port:
                                  lab.devices.find(
                                    (d) => d.id === e.target.value,
                                  )?.ports[0]?.name ?? "",
                              }
                            : {}),
                        })
                      }
                    >
                      {lab.devices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.hostname}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {"port" in g && (
                  <label>
                    المنفذ
                    <select
                      dir="ltr"
                      value={g.port}
                      onChange={(e) => setGoal(i, { port: e.target.value })}
                    >
                      {selectedDevice?.ports.map((p) => (
                        <option key={p.name}>{p.name}</option>
                      ))}
                    </select>
                  </label>
                )}
                {g.kind === "connectivity" && (
                  <label>
                    الجهاز الآخر
                    <select
                      value={g.targetDeviceId}
                      onChange={(e) =>
                        setGoal(i, { targetDeviceId: e.target.value })
                      }
                    >
                      {lab.devices
                        .filter(
                          (d) => d.id !== g.deviceId && d.kind !== "switch",
                        )
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.hostname}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {"expected" in g && (
                  <label>
                    النتيجة المطلوبة
                    <select
                      value={String(g.expected)}
                      onChange={(e) =>
                        setGoal(i, { expected: e.target.value === "true" })
                      }
                    >
                      <option value="true">
                        {g.kind === "portUp" ? "المنفذ مفعّل" : "الاتصال ينجح"}
                      </option>
                      <option value="false">
                        {g.kind === "portUp"
                          ? "المنفذ متوقف"
                          : "الاتصال ممنوع (عزل)"}
                      </option>
                    </select>
                  </label>
                )}
                {"vlan" in g && (
                  <label>
                    VLAN ID
                    <input
                      type="number"
                      value={g.vlan}
                      onChange={(e) =>
                        setGoal(i, { vlan: Number(e.target.value) })
                      }
                    />
                  </label>
                )}
                {"name" in g && (
                  <label>
                    الاسم المطلوب
                    <input
                      dir="ltr"
                      value={g.name ?? ""}
                      onChange={(e) =>
                        setGoal(i, { name: e.target.value || undefined })
                      }
                    />
                  </label>
                )}
                {g.kind === "trunk" && (
                  <div className="network-studio-grid">
                    <label>
                      Allowed VLANs
                      <input
                        dir="ltr"
                        value={g.allowed.join(",")}
                        onChange={(e) =>
                          setGoal(i, {
                            allowed: e.target.value.split(",").map(Number),
                          })
                        }
                      />
                    </label>
                    <label>
                      Native VLAN
                      <input
                        type="number"
                        value={g.nativeVlan}
                        onChange={(e) =>
                          setGoal(i, { nativeVlan: Number(e.target.value) })
                        }
                      />
                    </label>
                  </div>
                )}
                {g.kind === "ip" && (
                  <div className="network-studio-grid">
                    <label>
                      IP
                      <input
                        dir="ltr"
                        value={g.ip}
                        onChange={(e) => setGoal(i, { ip: e.target.value })}
                      />
                    </label>
                    <label>
                      Mask
                      <input
                        dir="ltr"
                        value={g.mask}
                        onChange={(e) => setGoal(i, { mask: e.target.value })}
                      />
                    </label>
                  </div>
                )}
                <button
                  className="network-studio-danger"
                  disabled={lab.goals.length <= 1}
                  onClick={() =>
                    update({ goals: lab.goals.filter((_, n) => n !== i) })
                  }
                >
                  حذف الشرط
                </button>
              </div>
            );
          })}
          <button
            disabled={lab.goals.length >= 24}
            onClick={() =>
              update({
                goals: [
                  ...lab.goals,
                  defaultGoal(
                    "portUp",
                    lab.devices,
                    unique(
                      "goal",
                      lab.goals.map((g) => g.id),
                    ),
                  ),
                ],
              })
            }
          >
            + شرط نجاح
          </button>
        </div>
      )}
      {tab === "solution" && (
        <div className="network-studio-fields">
          <p>
            الحل المرجعي خاص بالمرشد ولا يُرسل للطالب. يختبره الخادم قبل النشر،
            ولا يلزم أن يتبعه الطالب بنفس التسلسل.
          </p>
          <label>
            سطر لكل أمر: deviceId | command
            <textarea
              dir="ltr"
              rows={17}
              className="network-studio-code"
              value={lab.solution
                .map((s) => `${s.deviceId} | ${s.command}`)
                .join("\n")}
              onChange={(e) =>
                update({
                  solution: e.target.value
                    ? e.target.value.split("\n").map((line) => {
                        const i = line.indexOf("|");
                        return {
                          deviceId: line.slice(0, i).trim(),
                          command: line.slice(i + 1).trim(),
                        };
                      })
                    : [],
                })
              }
            />
          </label>
          <p>
            الأجهزة:{" "}
            <bdi>
              {lab.devices.map((d) => `${d.id} (${d.hostname})`).join(", ")}
            </bdi>
          </p>
        </div>
      )}
      {tab === "commands" && (
        <div className="network-studio-fields">
          <p>
            أوامر المحرك الأساسية متاحة دائمًا. انسخ أوامر مكتبة المسار لإضافتها
            إلى هذه النسخة من اللاب.
          </p>
          <button
            onClick={() => update({ commands: structuredClone(library) })}
          >
            تحديث أوامر اللاب من مرجع المسار
          </button>
          {lab.commands.map((c) => (
            <div className="network-studio-reference" key={c.id}>
              <strong>{c.title}</strong>
              <code dir="ltr">{c.syntax}</code>
              <p>{c.description}</p>
              <button
                onClick={() =>
                  update({
                    commands: lab.commands.filter((n) => n.id !== c.id),
                  })
                }
              >
                إزالة من هذا اللاب
              </button>
            </div>
          ))}
          <details>
            <summary>مرجع المحرك الأساسي</summary>
            {Object.entries(CLI_HELP).map(([mode, commands]) => (
              <div key={mode}>
                <h4>
                  <bdi>{mode}</bdi>
                </h4>
                <pre dir="ltr">{commands.join("\n")}</pre>
              </div>
            ))}
          </details>
        </div>
      )}
    </div>
  );
}
