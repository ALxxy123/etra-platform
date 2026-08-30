import { beforeEach, describe, expect, it, vi } from "vitest";
import { uploadProductImage } from "./storageUpload";

const { backendPostMock } = vi.hoisted(() => ({ backendPostMock: vi.fn() }));
vi.mock("./backendClient", () => ({ backendPost: backendPostMock }));

class FakeXMLHttpRequest {
  static latest: FakeXMLHttpRequest | undefined;
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = {
    onprogress: null,
  };
  status = 0;
  onload: ((event: ProgressEvent) => void) | null = null;
  onerror: ((event: ProgressEvent) => void) | null = null;
  onabort: ((event: ProgressEvent) => void) | null = null;
  onloadend: ((event: ProgressEvent) => void) | null = null;
  open = vi.fn();
  setRequestHeader = vi.fn();
  send = vi.fn();
  abort = vi.fn(() => this.onabort?.({} as ProgressEvent));

  constructor() {
    FakeXMLHttpRequest.latest = this;
  }
}

describe("uploadProductImage", () => {
  beforeEach(() => {
    backendPostMock.mockReset();
    vi.stubGlobal("XMLHttpRequest", FakeXMLHttpRequest);
    FakeXMLHttpRequest.latest = undefined;
  });

  it("requests a product ticket and reports PUT progress", async () => {
    const progress: number[] = [];
    backendPostMock
      .mockResolvedValueOnce({
        uploadUrl: "https://r2.test/upload",
        key: "product-images/2026-08-30/x.webp",
      })
      .mockResolvedValueOnce({ publicUrl: "https://files.test/x.webp" });
    const promise = uploadProductImage(
      new File(["x"], "x.webp", { type: "image/webp" }),
      { onProgress: (value) => progress.push(value) },
    );
    await Promise.resolve();
    const fakeXhr = FakeXMLHttpRequest.latest!;
    fakeXhr.upload.onprogress?.({
      lengthComputable: true,
      loaded: 5,
      total: 10,
    } as ProgressEvent);
    fakeXhr.status = 200;
    fakeXhr.onload?.({} as ProgressEvent);
    fakeXhr.onloadend?.({} as ProgressEvent);
    await expect(promise).resolves.toBe("https://files.test/x.webp");
    expect(progress).toContain(50);
    expect(fakeXhr.open).toHaveBeenCalledWith("PUT", "https://r2.test/upload");
    expect(fakeXhr.send.mock.calls[0]?.[0]).toBeInstanceOf(File);
    expect(backendPostMock).toHaveBeenCalledWith(
      "/storage/product-image/upload",
      { fileName: "x.webp", contentType: "image/webp", fileSize: 1 },
    );
    expect(backendPostMock).toHaveBeenLastCalledWith(
      "/storage/product-image/finalize",
      { key: "product-images/2026-08-30/x.webp" },
    );
  });

  it("aborts the PUT and rejects with AbortError", async () => {
    backendPostMock.mockResolvedValue({
      uploadUrl: "https://r2.test/upload",
      key: "product-images/2026-08-30/x.webp",
    });
    const controller = new AbortController();
    const promise = uploadProductImage(
      new File(["x"], "x.webp", { type: "image/webp" }),
      { signal: controller.signal },
    );
    await Promise.resolve();
    const fakeXhr = FakeXMLHttpRequest.latest!;
    controller.abort();
    expect(fakeXhr.abort).toHaveBeenCalledOnce();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  });

  it("does not start storage upload when aborted while requesting the ticket", async () => {
    let resolveTicket!: (value: unknown) => void;
    backendPostMock.mockReturnValue(
      new Promise((resolve) => {
        resolveTicket = resolve;
      }),
    );
    const controller = new AbortController();
    const promise = uploadProductImage(
      new File(["x"], "x.webp", { type: "image/webp" }),
      { signal: controller.signal },
    );
    controller.abort();
    resolveTicket({
      uploadUrl: "https://r2.test/upload",
      key: "product-images/2026-08-30/x.webp",
    });
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(FakeXMLHttpRequest.latest).toBeUndefined();
  });
});
