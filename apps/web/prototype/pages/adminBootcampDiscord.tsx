import { useCallback, useEffect, useState } from "react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { InputField } from "../components/InputField/InputField";
import {
  backendErrorMessage,
  backendGet,
  backendPost,
  backendPut,
} from "../lib/backendClient";
import { formatArNumber } from "../lib/formatAr";

type DiscordConfig = {
  configured: boolean;
  enabled: boolean;
  guildId: string;
  roleId: string;
  liveChannelId: string;
  serverReady: boolean;
  sync: { PENDING: number; SYNCED: number; FAILED: number };
};

type DiagnosticCheck = { key: string; label: string; ok: boolean; detail: string };

type SyncFailure = {
  id: string;
  student: { fullName: string; email: string };
  action: "GRANT" | "REVOKE";
  errorLabel: string;
  attempts: number;
  lastErrorAt: string | null;
};

/** نصوص لا أرقام: معرّفات Discord تفقد دقّتها لو حُوّلت إلى Number. */
const SNOWFLAKE = /^\d{17,20}$/;

/**
 * «تكامل Discord» لمعسكر محفوظ: التفعيل والمعرّفات الثلاثة، وفحص الإعداد،
 * وحالات فشل المزامنة مع إعادة المحاولة. يُحفظ مستقلاً عن نموذج المعسكر —
 * خطأ في معرّف لا يمنع حفظ السعر، ولا العكس.
 */
export function BootcampDiscordSettings({ courseId }: { courseId: string }) {
  const base = `/integrations/discord/admin/bootcamps/${courseId}`;
  const [config, setConfig] = useState<DiscordConfig | null>(null);
  const [form, setForm] = useState({ enabled: false, guildId: "", roleId: "", liveChannelId: "" });
  const [busy, setBusy] = useState<"save" | "diagnose" | "retry" | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [checks, setChecks] = useState<DiagnosticCheck[] | null>(null);
  const [failures, setFailures] = useState<SyncFailure[]>([]);

  const load = useCallback(async () => {
    try {
      const [loaded, failed] = await Promise.all([
        backendGet<DiscordConfig>(`${base}/config`),
        backendGet<SyncFailure[]>(`/integrations/discord/admin/sync-failures?courseId=${courseId}`),
      ]);
      setConfig(loaded);
      setForm({
        enabled: loaded.enabled,
        guildId: loaded.guildId,
        roleId: loaded.roleId,
        liveChannelId: loaded.liveChannelId,
      });
      setFailures(failed);
    } catch (error) {
      setMessage({ tone: "error", text: backendErrorMessage(error, "تعذّر تحميل إعداد Discord.") });
    }
  }, [base, courseId]);

  useEffect(() => {
    void load();
  }, [load]);

  const invalid = (value: string) => (value.trim() && !SNOWFLAKE.test(value.trim()) ? "أرقام فقط (١٧–٢٠ خانة)" : undefined);
  const complete = [form.guildId, form.roleId, form.liveChannelId].every((value) => SNOWFLAKE.test(value.trim()));

  async function save() {
    setBusy("save");
    setMessage(null);
    try {
      const saved = await backendPut<DiscordConfig>(`${base}/config`, {
        enabled: form.enabled,
        guildId: form.guildId.trim(),
        roleId: form.roleId.trim(),
        liveChannelId: form.liveChannelId.trim(),
      });
      setConfig(saved);
      setMessage({
        tone: "ok",
        text: saved.enabled
          ? "حُفظ الإعداد وفُعّل — تُزامن أدوار الطلاب المربوطين في الخلفية."
          : "حُفظ الإعداد (غير مفعّل).",
      });
    } catch (error) {
      setMessage({ tone: "error", text: backendErrorMessage(error, "تعذّر حفظ إعداد Discord.") });
    } finally {
      setBusy(null);
    }
  }

  async function diagnose() {
    setBusy("diagnose");
    setChecks(null);
    try {
      const result = await backendPost<{ ok: boolean; checks: DiagnosticCheck[] }>(`${base}/diagnostics`, {
        guildId: form.guildId.trim(),
        roleId: form.roleId.trim(),
        liveChannelId: form.liveChannelId.trim(),
      });
      setChecks(result.checks);
    } catch (error) {
      setMessage({ tone: "error", text: backendErrorMessage(error, "تعذّر فحص الإعداد.") });
    } finally {
      setBusy(null);
    }
  }

  async function retry() {
    setBusy("retry");
    try {
      const result = await backendPost<{ retried: number; stillFailing: number }>(
        `/integrations/discord/admin/sync-failures/retry?courseId=${courseId}`,
        {},
      );
      setMessage({
        tone: result.stillFailing ? "error" : "ok",
        text: result.stillFailing
          ? `أُعيدت المحاولة لـ${formatArNumber(result.retried)} طالب — ما زالت ${formatArNumber(result.stillFailing)} حالة فاشلة.`
          : "نجحت إعادة المحاولة لكل الحالات.",
      });
      await load();
    } catch (error) {
      setMessage({ tone: "error", text: backendErrorMessage(error, "تعذّرت إعادة المحاولة.") });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card style={{ marginBottom: 16, display: "grid", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <h3 className="etra-h4" style={{ margin: 0 }}>
          تكامل Discord
        </h3>
        {config ? (
          <Badge tone={config.enabled ? "success" : "gray"}>{config.enabled ? "مفعّل" : "غير مفعّل"}</Badge>
        ) : null}
        {config && !config.serverReady ? (
          <Badge tone="warning">متغيّرات Discord غير مكتملة على الخادم</Badge>
        ) : null}
      </div>
      <p className="etra-small" style={{ margin: 0 }}>
        المشترك الذي يربط حساب Discord يأخذ الدور تلقائياً فتظهر له فئة المعسكر وقناة البث، ويُنزع الدور عند
        انتهاء وصوله. السرّان <bdi>Client Secret</bdi> و<bdi>Bot Token</bdi> على الخادم وحده ولا يُدخلان هنا.
      </p>

      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
        <input
          type="checkbox"
          checked={form.enabled}
          disabled={!complete && !form.enabled}
          onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
        />
        تفعيل Discord لهذا المعسكر
        {!complete ? <span className="etra-small">أكمل المعرّفات الثلاثة أولاً.</span> : null}
      </label>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))", gap: 12 }}>
        {(
          [
            ["guildId", "Guild ID (السيرفر)"],
            ["roleId", "Role ID (دور المعسكر)"],
            ["liveChannelId", "Live Channel ID (قناة البث)"],
          ] as const
        ).map(([key, label]) => (
          <InputField
            key={key}
            id={`discord-${key}`}
            label={label}
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            value={form[key]}
            error={invalid(form[key])}
            onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
          />
        ))}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button variant="primary" onClick={() => void save()} disabled={busy !== null || !complete}>
          {busy === "save" ? "جارٍ الحفظ…" : "حفظ إعداد Discord"}
        </Button>
        <Button variant="secondary" onClick={() => void diagnose()} disabled={busy !== null || !complete}>
          {busy === "diagnose" ? "جارٍ الفحص…" : "فحص الإعداد"}
        </Button>
      </div>

      {message ? (
        <p
          className="etra-small"
          role={message.tone === "error" ? "alert" : "status"}
          style={{ margin: 0, fontWeight: 700, color: message.tone === "error" ? "var(--etra-error, #b91c1c)" : undefined }}
        >
          {message.text}
        </p>
      ) : null}

      {checks ? (
        <ul style={{ margin: 0, paddingInlineStart: 0, listStyle: "none", display: "grid", gap: 6 }}>
          {checks.map((check) => (
            <li key={check.key} style={{ display: "flex", gap: 8, alignItems: "baseline", fontSize: 14 }}>
              <span aria-hidden style={{ color: check.ok ? "var(--admin-ink-success, #0f7a4a)" : "var(--admin-ink-error, #a52828)", fontWeight: 700 }}>
                {check.ok ? "✓" : "✗"}
              </span>
              <span>
                <strong>{check.label}</strong> — <span className="etra-small">{check.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {config ? (
        <p className="etra-small" style={{ margin: 0 }}>
          أدوار ممنوحة: {formatArNumber(config.sync.SYNCED)} · قيد المزامنة: {formatArNumber(config.sync.PENDING)} ·
          فاشلة: {formatArNumber(config.sync.FAILED)}
        </p>
      ) : null}

      {failures.length ? (
        <div style={{ display: "grid", gap: 8 }}>
          <strong style={{ fontSize: 14 }}>حالات فشل المزامنة</strong>
          <ul style={{ margin: 0, paddingInlineStart: 18, display: "grid", gap: 4, fontSize: 13.5 }}>
            {failures.map((row) => (
              <li key={row.id}>
                {row.student.fullName} ({row.student.email}) — {row.action === "GRANT" ? "منح" : "نزع"}:{" "}
                {row.errorLabel} · محاولات {formatArNumber(row.attempts)}
              </li>
            ))}
          </ul>
          <div>
            <Button variant="secondary" size="sm" onClick={() => void retry()} disabled={busy !== null}>
              {busy === "retry" ? "جارٍ إعادة المحاولة…" : "إعادة المحاولة الآن"}
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
