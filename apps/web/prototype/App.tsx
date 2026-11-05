import { useEffect, useRef, useState } from "react";
import {
  createBrowserRouter,
  RouterProvider,
  useLocation,
  useNavigationType,
} from "react-router-dom";
import { AppRoutes } from "./AppRoutes";
import { trackPageview } from "../lib/analytics";
import { captureReferral } from "./lib/referral";
import { LabConfirmProvider } from "./pages/labs/LabConfirm";
import { ConfirmDialogHost } from "./components/ConfirmDialog/ConfirmDialog";

export default function App() {
  // A data router enables real navigation blocking (including browser Back).
  // Existing nested Routes remain unchanged; no loaders or external requests.
  const [router] = useState(() =>
    createBrowserRouter([{ path: "*", element: <AppFrame /> }]),
  );
  return <RouterProvider router={router} />;
}

function AppFrame() {
  return (
    <LabConfirmProvider>
      <PageviewTracker />
      <ReferralCapture />
      <HashScroller />
      <AppRoutes />
      <ConfirmDialogHost />
    </LabConfirmProvider>
  );
}

/** New pages start at their decision header. Hash links wait for lazy content. */
function HashScroller() {
  const { pathname, hash } = useLocation();
  const navigationType = useNavigationType();
  const previousPath = useRef(pathname);

  useEffect(() => {
    const changedPage = previousPath.current !== pathname;
    previousPath.current = pathname;
    if (!hash) {
      if (changedPage && navigationType !== "POP")
        window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    let id: string;
    try {
      id = decodeURIComponent(hash.slice(1));
    } catch {
      return;
    }
    const reveal = () => {
      const target = document.getElementById(id);
      if (!target) return false;
      target.scrollIntoView({ block: "start", behavior: "instant" });
      return true;
    };
    if (reveal()) return;
    const observer = new MutationObserver(() => {
      if (reveal()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timeout = window.setTimeout(() => observer.disconnect(), 5000);
    return () => {
      observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, [pathname, hash, navigationType]);

  return null;
}

/**
 * الموجّه في المتصفح لا يُعيد تحميل الصفحة، فالالتقاط التلقائي للزيارات يسجّل
 * زيارة واحدة للجلسة كلها ويجعل قمع التحويل بلا معنى. هنا تُرسل زيارة عند كل
 * تغيّر مسار فعلي.
 */
function PageviewTracker() {
  const { pathname, search } = useLocation();

  useEffect(() => {
    trackPageview(pathname + search);
  }, [pathname, search]);

  return null;
}

/** رابط سفير (`?ref=`) على أي صفحة يُحفظ حتى الشراء — انظر `lib/referral`. */
function ReferralCapture() {
  const { search } = useLocation();
  useEffect(() => {
    if (search.includes("ref=")) captureReferral(search);
  }, [search]);
  return null;
}
