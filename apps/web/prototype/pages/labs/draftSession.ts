export type DraftRecord<T> = {
  owner: string;
  id: string;
  revision: number;
  value: T;
  updatedAt: number;
};
export type DraftState<T> = {
  id: string;
  revision: number;
  value?: T;
  dirty: boolean;
  saving: boolean;
  error: string;
  conflict: boolean;
  storageError: boolean;
  version: number;
  recovery?: DraftRecord<T>;
  writable: boolean;
  savedAt?: number;
};
type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
export const draftKey = (owner: string, scope: string, id: string) =>
  `etra-lab-draft:${encodeURIComponent(owner)}:${scope}:${encodeURIComponent(id)}`;
const MAX_LOCAL = 900_000;
const WEEK = 7 * 24 * 60 * 60 * 1000;
// Client recovery is never authorization or grading evidence. All restores go
// through the normal versioned API, using the current authenticated identity.
export class DraftSession<T> {
  state: DraftState<T> = {
    id: "",
    revision: 0,
    dirty: false,
    saving: false,
    error: "",
    conflict: false,
    storageError: false,
    version: 0,
    writable: false,
  };
  private listeners = new Set<() => void>();
  private pending?: Promise<void>;
  private generation = 0;
  constructor(
    readonly owner: string,
    readonly scope: string,
    private storage: () => Storage,
    private identity: () => string | undefined,
    private commit: (
      id: string,
      revision: number,
      value: T,
    ) => Promise<{ revision: number; value: T }>,
    private validate: (value: unknown) => value is T,
  ) {}
  setCommit(
    commit: (
      id: string,
      revision: number,
      value: T,
    ) => Promise<{ revision: number; value: T }>,
  ) {
    this.commit = commit;
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  snapshot = () => this.state;
  private emit(patch: Partial<DraftState<T>>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }
  private key() {
    return draftKey(this.owner, this.scope, this.state.id);
  }
  private remove() {
    try {
      this.storage().removeItem(this.key());
    } catch {
      this.emit({ storageError: true });
    }
  }
  private persist() {
    if (
      !this.state.writable ||
      !this.state.dirty ||
      this.identity() !== this.owner
    )
      return;
    try {
      const text = JSON.stringify({
        owner: this.owner,
        id: this.state.id,
        revision: this.state.revision,
        value: this.state.value,
        updatedAt: Date.now(),
      });
      if (text.length > MAX_LOCAL) throw Error("quota");
      this.storage().setItem(this.key(), text);
      if (this.state.storageError) this.emit({ storageError: false });
    } catch {
      this.emit({ storageError: true });
    }
  }
  open(id: string, revision: number, value: T, writable = true) {
    this.generation++;
    this.emit({
      id,
      revision,
      value,
      writable,
      dirty: false,
      saving: false,
      error: "",
      conflict: false,
      recovery: undefined,
      storageError: false,
      version: this.state.version + 1,
    });
    if (!writable || this.identity() !== this.owner) return;
    try {
      const text = this.storage().getItem(this.key());
      if (!text) return;
      if (text.length > MAX_LOCAL) {
        this.remove();
        return;
      }
      const r = JSON.parse(text) as DraftRecord<unknown>;
      if (
        r.owner !== this.owner ||
        r.id !== id ||
        !Number.isInteger(r.revision) ||
        r.revision < 0 ||
        !Number.isFinite(r.updatedAt) ||
        Date.now() - r.updatedAt > WEEK ||
        !this.validate(r.value)
      ) {
        this.remove();
        return;
      }
      if (JSON.stringify(value) === JSON.stringify(r.value)) {
        this.remove();
        return;
      }
      this.emit({ recovery: r as DraftRecord<T> });
    } catch {
      this.emit({ storageError: true });
    }
  }
  close() {
    this.generation++;
    this.emit({
      id: "",
      value: undefined,
      dirty: false,
      saving: false,
      error: "",
      conflict: false,
      recovery: undefined,
      writable: false,
      version: this.state.version + 1,
    });
  }
  update(value: T) {
    if (
      !this.state.writable ||
      this.state.recovery ||
      this.identity() !== this.owner
    )
      return;
    this.emit({
      value,
      dirty: true,
      error: "",
      version: this.state.version + 1,
    });
    this.persist(); // synchronous, before a route change can unmount the editor
  }
  restore() {
    const r = this.state.recovery;
    // A different revision is not silently merged or overwritten.
    if (!r || r.revision !== this.state.revision) return;
    this.emit({ recovery: undefined });
    this.update(r.value);
  }
  forgetRecovery() {
    this.remove();
    this.emit({ recovery: undefined });
  }
  save = async (): Promise<void> => {
    if (this.pending) {
      await this.pending;
      if (this.state.dirty && !this.state.conflict) return this.save();
      return;
    }
    const s = this.state,
      generation = this.generation;
    if (!s.dirty || s.value === undefined || !s.writable) return;
    if (s.conflict)
      throw Error(
        "تغيّرت نسخة الخادم؛ نزّل مسودتك ثم افتح المحفوظ للمقارنة، ولا تستبدله تلقائيًا.",
      );
    if (this.identity() !== this.owner)
      throw Error("تغيّرت الجلسة؛ سجّل الدخول بحساب صاحب المسودة.");
    this.emit({ saving: true, error: "" });
    this.pending = (async () => {
      try {
        const result = await this.commit(s.id, s.revision, s.value as T);
        if (generation !== this.generation) return;
        const changedWhileSaving = this.state.version !== s.version;
        this.emit({
          revision: result.revision,
          value: changedWhileSaving ? this.state.value : result.value,
          dirty: changedWhileSaving,
          saving: false,
          savedAt: Date.now(),
        });
        if (changedWhileSaving) this.persist();
        else this.remove();
      } catch (e) {
        if (generation === this.generation) {
          const error = e as { status?: number; message?: string };
          this.emit({
            saving: false,
            error:
              error.message ||
              "تعذر الحفظ؛ تبقى مسودتك المحلية قابلة للاستعادة.",
            conflict: error.status === 409,
          });
          this.persist();
        }
        throw e;
      } finally {
        this.pending = undefined;
      }
    })();
    return this.pending;
  };
}
