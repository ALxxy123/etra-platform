import { describe, it, expect, vi } from "vitest";
import { DraftSession, draftKey } from "./draftSession";
const valid = (v: unknown): v is { text: string } =>
  !!v && typeof (v as { text?: unknown }).text === "string";
function setup(owner = "student-a") {
  const data = new Map<string, string>(),
    identity = { current: owner };
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
  };
  const commit = vi.fn(
    async (_id: string, revision: number, value: { text: string }) => ({
      revision: revision + 1,
      value,
    }),
  );
  const session = new DraftSession(
    owner,
    "student",
    () => storage,
    () => identity.current,
    commit,
    valid,
  );
  session.open("attempt", 2, { text: "server" });
  return { session, commit, data, identity, storage };
}
describe("recoverable versioned lab drafts", () => {
  it("persists the edit synchronously, before route unmount", () => {
    const { session, data } = setup();
    session.update({ text: "edited" });
    expect(
      JSON.parse(data.get(draftKey("student-a", "student", "attempt"))!).value
        .text,
    ).toBe("edited");
  });
  it("restores only matching owner, resource and revision without autosubmitting", () => {
    const { session, data } = setup();
    session.update({ text: "edited" });
    session.open("attempt", 2, { text: "server" });
    expect(session.state.recovery?.value.text).toBe("edited");
    expect(session.state.dirty).toBe(false);
    session.restore();
    expect(session.state.value?.text).toBe("edited");
    expect(data.size).toBe(1);
  });
  it("does not silently overwrite a newer server revision", () => {
    const { session } = setup();
    session.update({ text: "old local" });
    session.open("attempt", 3, { text: "new server" });
    session.restore();
    expect(session.state.value?.text).toBe("new server");
    expect(session.state.recovery?.revision).toBe(2);
  });
  it("never restores another account's draft", () => {
    const { session, data } = setup();
    data.set(
      draftKey("student-a", "student", "attempt"),
      JSON.stringify({
        owner: "other",
        id: "attempt",
        revision: 2,
        value: { text: "PRIVATE" },
        updatedAt: Date.now(),
      }),
    );
    session.open("attempt", 2, { text: "server" });
    expect(session.state.recovery).toBeUndefined();
    expect(session.state.value?.text).toBe("server");
  });
  it("retains edits made while a save is in flight, using the acknowledged revision next", async () => {
    const { session, commit, data } = setup();
    let done!: (v: { revision: number; value: { text: string } }) => void;
    commit.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          done = resolve;
        }),
    );
    session.update({ text: "first" });
    const saving = session.save();
    session.update({ text: "second" });
    done({ revision: 3, value: { text: "first" } });
    await saving;
    expect(session.state.value?.text).toBe("second");
    expect(session.state.dirty).toBe(true);
    expect(session.state.revision).toBe(3);
    await session.save();
    expect(commit.mock.calls[1]?.[1]).toBe(3);
    expect(session.state.dirty).toBe(false);
    expect(data.size).toBe(0);
  });
  it("preserves work on network failure and retries explicitly", async () => {
    const { session, commit, data } = setup();
    commit.mockRejectedValueOnce(Error("offline"));
    session.update({ text: "keep" });
    await expect(session.save()).rejects.toThrow("offline");
    expect(session.state.dirty).toBe(true);
    expect(data.size).toBe(1);
    await session.save();
    expect(session.state.dirty).toBe(false);
  });
  it("freezes conflicting saves instead of retrying and overwriting", async () => {
    const { session, commit } = setup();
    commit.mockRejectedValueOnce(
      Object.assign(Error("changed"), { status: 409 }),
    );
    session.update({ text: "keep" });
    await expect(session.save()).rejects.toThrow();
    await expect(session.save()).rejects.toThrow("نسخة");
    expect(commit).toHaveBeenCalledTimes(1);
    expect(session.state.conflict).toBe(true);
  });
  it("blocks writes after an identity change and never touches another owner", async () => {
    const { session, identity, commit } = setup();
    session.update({ text: "keep" });
    identity.current = "student-b";
    await expect(session.save()).rejects.toThrow("الجلسة");
    session.update({ text: "other" });
    expect(session.state.value?.text).toBe("keep");
    expect(commit).not.toHaveBeenCalled();
  });
  it("does not save locked/archived attempts", async () => {
    const { session, commit } = setup();
    session.open("attempt", 4, { text: "submitted" }, false);
    session.update({ text: "forged" });
    await session.save();
    expect(session.state.value?.text).toBe("submitted");
    expect(commit).not.toHaveBeenCalled();
  });
  it("reports unavailable local storage while keeping the edit for server save", async () => {
    const identity = () => "u",
      commit = vi.fn(async (_id: string, r: number, v: { text: string }) => ({
        revision: r + 1,
        value: v,
      }));
    const s = new DraftSession(
      "u",
      "student",
      () => {
        throw Error("quota");
      },
      identity,
      commit,
      valid,
    );
    s.open("a", 0, { text: "" });
    s.update({ text: "important" });
    expect(s.state.storageError).toBe(true);
    await s.save();
    expect(commit).toHaveBeenCalledOnce();
  });
});
