import { useEffect, useState } from "react";

/**
 * «الآن» يتجدّد وحده — لعدّ تنازلي تتبدّل معه حالة الجلسة بلا تحديث للصفحة.
 *
 * الإيقاع يتبع قرب الحدث: كل ثانية حين يكون أقرب من ساعة، وإلا كل ٣٠ ثانية —
 * عدٌّ بالأيام لا يستحق مؤقّتاً كل ثانية على جوال الطالب.
 */
export function useNow(nextEventAt?: number | null): Date {
  const [now, setNow] = useState(() => new Date());
  const near = nextEventAt != null && nextEventAt - now.getTime() < 60 * 60_000;
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), near ? 1000 : 30_000);
    return () => window.clearInterval(timer);
  }, [near]);
  return now;
}
