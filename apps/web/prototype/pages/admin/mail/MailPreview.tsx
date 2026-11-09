import { useEffect, useRef, useState } from "react";
import { Button } from "../../../components/Button/Button";

export function MailPreview({
  html,
  loading,
  error,
}: {
  html: string;
  loading?: boolean;
  error?: string;
}) {
  const [mobile, setMobile] = useState(false);
  const canvas = useRef<HTMLDivElement>(null);
  const [availableWidth, setAvailableWidth] = useState(300);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setAvailableWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const viewportWidth = mobile ? 360 : 680;
  const scale = Math.min(1, Math.max(1, availableWidth) / viewportWidth);
  // Keep the document origin for reliable iframe painting; scripts, forms, popups
  // and top navigation remain denied by sandbox. The server escapes all content.
  const document = html.replace(
    "<head>",
    "<head><meta http-equiv=\"Content-Security-Policy\" content=\"script-src 'none'; object-src 'none'; form-action 'none'\">",
  );
  return (
    <section className="etra-mail-preview" aria-label="معاينة الرسالة">
      <div className="etra-mail-preview__toolbar">
        <strong>كما يراها المستلم</strong>
        <div>
          <Button
            size="sm"
            variant={mobile ? "ghost" : "secondary"}
            aria-pressed={!mobile}
            onClick={() => setMobile(false)}
          >
            كمبيوتر
          </Button>
          <Button
            size="sm"
            variant={mobile ? "secondary" : "ghost"}
            aria-pressed={mobile}
            onClick={() => setMobile(true)}
          >
            جوال
          </Button>
        </div>
      </div>
      <div className="etra-mail-preview__canvas" ref={canvas}>
        {error ? (
          <p role="alert">{error}</p>
        ) : loading ? (
          <p role="status">جارٍ تجهيز المعاينة…</p>
        ) : html ? (
          <div
            className="etra-mail-preview__viewport"
            style={{ width: viewportWidth * scale, height: 1100 * scale }}
          >
            <iframe
              title="معاينة قالب بريد اترا"
              sandbox="allow-same-origin"
              referrerPolicy="no-referrer"
              srcDoc={document}
              style={{
                width: viewportWidth,
                height: 1100,
                transform: `scale(${scale})`,
              }}
            />
          </div>
        ) : (
          <p>اكتب رسالتك لتظهر المعاينة هنا.</p>
        )}
      </div>
      <p className="etra-mail-muted">
        قالب اترا الرسمي · قد يختلف عرض الخط قليلًا حسب تطبيق البريد.
      </p>
    </section>
  );
}
