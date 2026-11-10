import { type FormEvent, useState } from "react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { backendErrorMessage, backendPost } from "../lib/backendClient";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import "./accountSecurity.css";

type TotpStatus = {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesLeft: number;
};

type TotpSetup = { secret: string; keyUri: string; qrDataUrl: string };

const INITIAL_STATUS: TotpStatus = {
  enabled: false,
  enabledAt: null,
  recoveryCodesLeft: 0,
};

/** السرّ في مجموعات رباعية — يُكتب باليد دون أن تضيع العين في ٣٢ حرفاً. */
function groupSecret(secret: string): string {
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

function formatDate(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-arab", {
    dateStyle: "long",
    timeZone: "Asia/Riyadh",
  }).format(new Date(iso));
}

/**
 * أمان الحساب لطاقم المنصة: التحقق بخطوتين بتطبيق مصادقة.
 *
 * كل ما يُعرض هنا من الخادم (`/auth/totp`)؛ الواجهة لا تحسب رمزاً ولا تحفظ
 * سرّاً. السرّ ورموز الاسترداد يمرّان بالحالة المحلية مرة واحدة ثم يُمحيان
 * بمغادرة الصفحة — لا تخزين محلي.
 */
export function AccountSecurityPage() {
  const statusResource = useBackendResource<TotpStatus>({
    path: "/auth/totp",
    initial: INITIAL_STATUS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل حالة التحقق بخطوتين",
  });
  const status = statusResource.data;

  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [panel, setPanel] = useState<"none" | "regenerate" | "disable">("none");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function reset() {
    setCode("");
    setError(null);
    setCopied(false);
  }

  async function act(action: () => Promise<void>, fallback: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(backendErrorMessage(err, fallback));
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  const beginSetup = () =>
    act(async () => {
      setSetup(await backendPost<TotpSetup>("/auth/totp/setup", {}));
      reset();
    }, "تعذّر بدء الإعداد");

  const confirmSetup = (event: FormEvent) => {
    event.preventDefault();
    void act(async () => {
      const result = await backendPost<{ recoveryCodes: string[] }>(
        "/auth/totp/enable",
        { code },
      );
      setRecoveryCodes(result.recoveryCodes);
      setSetup(null);
      reset();
      statusResource.retry();
    }, "تعذّر تفعيل التحقق بخطوتين");
  };

  const regenerate = (event: FormEvent) => {
    event.preventDefault();
    void act(async () => {
      const result = await backendPost<{ recoveryCodes: string[] }>(
        "/auth/totp/recovery-codes",
        { code },
      );
      setRecoveryCodes(result.recoveryCodes);
      setPanel("none");
      reset();
      statusResource.retry();
    }, "تعذّر إصدار رموز جديدة");
  };

  const disable = (event: FormEvent) => {
    event.preventDefault();
    void act(async () => {
      await backendPost("/auth/totp/disable", { code });
      setPanel("none");
      setRecoveryCodes(null);
      reset();
      statusResource.retry();
    }, "تعذّر إيقاف التحقق بخطوتين");
  };

  async function copyCodes(codes: string[]) {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
    } catch {
      setError("تعذّر النسخ — انسخ الرموز يدوياً.");
    }
  }

  function downloadCodes(codes: string[]) {
    const blob = new Blob(
      [
        `رموز استرداد التحقق بخطوتين — إترا\n`,
        `كل رمز يُستعمل مرة واحدة. احفظها في مكان آمن بعيداً عن جوالك.\n\n`,
        codes.join("\n"),
        "\n",
      ],
      { type: "text/plain;charset=utf-8" },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "etra-recovery-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  const header = (
    <PageHeader
      title="أمان الحساب"
      subtitle="التحقق بخطوتين يطلب رمزاً من جوالك بعد كلمة المرور أو قوقل، فلا يكفي أحدهما وحده لدخول حسابك."
    />
  );

  if (statusResource.status !== "success") {
    return (
      <Container>
        {header}
        <DashboardResourceState
          state={statusResource}
          emptyTitle="لا توجد بيانات"
          onRetry={statusResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  const codeField = (id: string, label: string, recoveryAllowed: boolean) => (
    <>
      <label className="etra-field__label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="etra-input account-security__code"
        inputMode={recoveryAllowed ? "text" : "numeric"}
        autoComplete="one-time-code"
        spellCheck={false}
        maxLength={recoveryAllowed ? 16 : 6}
        value={code}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => {
          const value = event.target.value;
          setCode(
            recoveryAllowed
              ? value.toUpperCase().slice(0, 16)
              : value.replace(/\D/g, "").slice(0, 6),
          );
          if (error) setError(null);
        }}
      />
      {error ? (
        <p id={`${id}-error`} className="account-security__error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );

  return (
    <Container>
      {header}

      {recoveryCodes ? (
        <Card className="account-security__card account-security__card--notice">
          <h2 className="etra-h4">احفظ رموز الاسترداد الآن</h2>
          <p className="etra-body">
            هذه الرموز طريقك الوحيد للدخول إن فقدت جوالك. لن تُعرض مرة أخرى،
            وكل رمز يُستعمل مرة واحدة. احفظها بعيداً عن الجوال نفسه.
          </p>
          <ul className="account-security__codes" dir="ltr">
            {recoveryCodes.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <div className="account-security__actions">
            <Button variant="secondary" onClick={() => copyCodes(recoveryCodes)}>
              {copied ? "نُسخت" : "نسخ الرموز"}
            </Button>
            <Button
              variant="secondary"
              onClick={() => downloadCodes(recoveryCodes)}
            >
              تنزيل ملف نصي
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setRecoveryCodes(null);
                reset();
              }}
            >
              حفظتها
            </Button>
          </div>
          {error ? (
            <p className="account-security__error" role="alert">
              {error}
            </p>
          ) : null}
        </Card>
      ) : null}

      <Card className="account-security__card">
        <div className="account-security__head">
          <h2 className="etra-h4">التحقق بخطوتين بتطبيق مصادقة</h2>
          <Badge tone={status.enabled ? "success" : "warning"}>
            {status.enabled ? "مفعّل" : "غير مفعّل"}
          </Badge>
        </div>

        {status.enabled ? (
          <>
            <p className="etra-body">
              مفعّل منذ {formatDate(status.enabledAt)}. بقي لديك{" "}
              <strong>{formatArNumber(status.recoveryCodesLeft)}</strong> من رموز
              الاسترداد.
              {status.recoveryCodesLeft <= 3
                ? " أصدر رموزاً جديدة قبل أن تنفد."
                : ""}
            </p>

            {panel === "none" ? (
              <div className="account-security__actions">
                <Button
                  variant="secondary"
                  onClick={() => {
                    reset();
                    setPanel("regenerate");
                  }}
                >
                  إصدار رموز استرداد جديدة
                </Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    reset();
                    setPanel("disable");
                  }}
                >
                  إيقاف التحقق بخطوتين
                </Button>
              </div>
            ) : null}

            {panel === "regenerate" ? (
              <form className="account-security__form" onSubmit={regenerate}>
                <p className="etra-small">
                  الرموز الحالية تتوقف فور إصدار الجديدة. أدخل رمز التطبيق
                  للتأكيد.
                </p>
                {codeField("totp-regenerate", "رمز التطبيق", false)}
                <div className="account-security__actions">
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={busy || code.length !== 6}
                  >
                    {busy ? "جارٍ الإصدار..." : "إصدار الرموز"}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      reset();
                      setPanel("none");
                    }}
                  >
                    إلغاء
                  </Button>
                </div>
              </form>
            ) : null}

            {panel === "disable" ? (
              <form className="account-security__form" onSubmit={disable}>
                <p className="etra-small">
                  بعد الإيقاف يكفي لدخول حسابك كلمة المرور أو قوقل وحده. أدخل
                  رمز التطبيق أو رمز استرداد للتأكيد.
                </p>
                {codeField("totp-disable", "رمز التطبيق أو رمز استرداد", true)}
                <div className="account-security__actions">
                  <Button
                    type="submit"
                    variant="danger"
                    disabled={busy || code.trim().length < 6}
                  >
                    {busy ? "جارٍ الإيقاف..." : "تأكيد الإيقاف"}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      reset();
                      setPanel("none");
                    }}
                  >
                    إلغاء
                  </Button>
                </div>
              </form>
            ) : null}
          </>
        ) : setup ? (
          <form className="account-security__form" onSubmit={confirmSetup}>
            <ol className="account-security__steps">
              <li>
                ثبّت تطبيق مصادقة على جوالك (Google Authenticator أو Microsoft
                Authenticator أو 1Password أو ما يماثلها).
              </li>
              <li>
                امسح الرمز من التطبيق، أو أدخل المفتاح يدوياً:
                <div className="account-security__qr">
                  <img
                    src={setup.qrDataUrl}
                    width={232}
                    height={232}
                    alt="رمز QR لإضافة حساب إترا إلى تطبيق المصادقة"
                  />
                  <code dir="ltr" className="account-security__secret">
                    {groupSecret(setup.secret)}
                  </code>
                </div>
              </li>
              <li>أدخل الرمز المكوّن من ٦ أرقام الذي يعرضه التطبيق.</li>
            </ol>
            {codeField("totp-enable", "رمز التطبيق", false)}
            <div className="account-security__actions">
              <Button
                type="submit"
                variant="primary"
                disabled={busy || code.length !== 6}
              >
                {busy ? "جارٍ التفعيل..." : "تفعيل"}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setSetup(null);
                  reset();
                }}
              >
                إلغاء
              </Button>
            </div>
          </form>
        ) : (
          <>
            <p className="etra-body">
              حسابك يملك صلاحيات على أموال المنصة وبيانات مستخدميها. بلا خطوة
              ثانية، تسريب كلمة المرور أو اختراق حساب قوقل يكفي للدخول إليه.
            </p>
            <p className="etra-small">
              يعمل التطبيق بلا إنترنت ولا يعتمد على البريد، وتحصل عند التفعيل
              على رموز استرداد للطوارئ.
            </p>
            <div className="account-security__actions">
              <Button variant="primary" disabled={busy} onClick={beginSetup}>
                {busy ? "جارٍ التحضير..." : "تفعيل التحقق بخطوتين"}
              </Button>
            </div>
            {error ? (
              <p className="account-security__error" role="alert">
                {error}
              </p>
            ) : null}
          </>
        )}
      </Card>
    </Container>
  );
}
