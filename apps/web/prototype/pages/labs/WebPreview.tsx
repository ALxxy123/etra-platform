import {
  SandpackProvider,
  SandpackPreview,
  SandpackConsole,
} from "@codesandbox/sandpack-react";
import {
  frameworkAvailable,
  type LabFile,
  type LabDefinition,
} from "@etra/guidance-labs/browser";
export default function WebPreview({
  files,
  framework,
}: {
  files: LabFile[];
  framework: LabDefinition["framework"];
}) {
  if (!frameworkAvailable(framework))
    return (
      <p className="gl-note" dir="rtl" role="status">
        معاينة Svelte موقوفة مؤقتًا لمشكلة توافق في مزود التشغيل. ملفاتك محفوظة
        وقابلة للتحرير والتنزيل؛ اختر بيئة معتمدة أو اطلب من المرشد تعديل اللاب.
        لا تُحسب المعاينة دليل اجتياز.
      </p>
    );
  const code = Object.fromEntries(
    files
      .filter((f) => /\.(tsx?|jsx?|css|html|vue|json|svelte)$/.test(f.name))
      .map((f) => ["/" + f.name, { code: f.content, readOnly: true }]),
  );
  return (
    <div className="gl-webpreview" dir="ltr">
      <SandpackProvider
        template={framework}
        files={code}
        options={{
          bundlerURL: "https://2-19-8-sandpack.codesandbox.io/",
        }}
      >
        <SandpackPreview
          showOpenInCodeSandbox={false}
          showRefreshButton
          style={{ height: 360 }}
        />
        <SandpackConsole
          standalone
          maxMessageCount={100}
          style={{ height: 140 }}
        />
      </SandpackProvider>
    </div>
  );
}
