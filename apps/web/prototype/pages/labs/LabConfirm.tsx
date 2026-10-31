import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
const Context = createContext<((message: string) => Promise<boolean>) | null>(
  null,
);
export function LabConfirmProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState(""),
    dialog = useRef<HTMLDialogElement>(null),
    resolver = useRef<((yes: boolean) => void) | undefined>(undefined),
    previous = useRef<HTMLElement | null>(null),
    id = useId();
  const finish = useCallback((yes: boolean) => {
    dialog.current?.close();
    setMessage("");
    resolver.current?.(yes);
    resolver.current = undefined;
    previous.current?.focus();
  }, []);
  const ask = useCallback(
    (text: string) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false);
        previous.current = document.activeElement as HTMLElement | null;
        resolver.current = resolve;
        setMessage(text);
      }),
    [],
  );
  useEffect(() => {
    if (message && !dialog.current?.open) dialog.current?.showModal();
  }, [message]);
  useEffect(
    () => () => {
      resolver.current?.(false);
    },
    [],
  );
  return (
    <Context.Provider value={ask}>
      {children}
      <dialog
        ref={dialog}
        className="etra-guidance-lab-confirm"
        role="alertdialog"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-message`}
        onCancel={(e) => {
          e.preventDefault();
          finish(false);
        }}
      >
        <h2 id={`${id}-title`}>تأكيد الإجراء</h2>
        <p id={`${id}-message`}>{message}</p>
        <div>
          <button autoFocus onClick={() => finish(false)}>
            إلغاء والبقاء
          </button>
          <button className="etra-confirm-accept" onClick={() => finish(true)}>
            نعم، متابعة
          </button>
        </div>
      </dialog>
    </Context.Provider>
  );
}
export function useLabConfirm() {
  const confirm = useContext(Context);
  if (!confirm) throw Error("LabConfirmProvider is required");
  return confirm;
}
