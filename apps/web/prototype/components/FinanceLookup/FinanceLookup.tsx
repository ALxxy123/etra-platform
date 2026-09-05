import { useEffect, useState } from "react";
import { InputField, SelectField } from "../InputField/InputField";
import { backendGet, backendErrorMessage } from "../../lib/backendClient";
type Option = { id: string; label: string };
export function FinanceLookup({
  kind,
  value,
  onChange,
  disabled = false,
}: {
  kind: "students" | "courses";
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<Option[]>([]);
  const [selected, setSelected] = useState<Option | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setError("");
      backendGet<Option[]>(
        `/payments/admin/manual/options?kind=${kind}&q=${encodeURIComponent(query)}`,
      )
        .then((rows) => {
          if (active) setOptions(rows);
        })
        .catch((error) => {
          if (active) {
            setOptions([]);
            setError(
              backendErrorMessage(
                error,
                "تعذّر البحث. عدّل البحث للمحاولة مجدداً.",
              ),
            );
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [kind, query]);
  const rows =
    selected &&
    selected.id === value &&
    !options.some((row) => row.id === value)
      ? [selected, ...options]
      : options;
  return (
    <div>
      <InputField
        label={
          kind === "students" ? "ابحث بالاسم أو البريد" : "ابحث باسم المعسكر"
        }
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        disabled={disabled}
        maxLength={100}
      />
      <SelectField
        label={kind === "students" ? "الطالب" : "المعسكر"}
        value={value}
        disabled={disabled}
        error={error || undefined}
        hint={
          loading
            ? "جارٍ البحث…"
            : "تظهر أول 20 نتيجة. حدّد اختيارك قبل التأكيد."
        }
        onChange={(event) => {
          const id = event.target.value;
          setSelected(rows.find((row) => row.id === id) ?? null);
          onChange(id);
        }}
      >
        <option value="">اختر من النتائج</option>
        {rows.map((row) => (
          <option key={row.id} value={row.id}>
            {row.label}
          </option>
        ))}
      </SelectField>
    </div>
  );
}
