import { describe, expect, it } from "vitest";
import { verificationQr, verificationQrDataUrl } from "./certificate-qr";
import { layoutCertificateText } from "./certificate-pdf";

describe("certificate verification and name fitting", () => {
  it("encodes the complete actual URL and reserves the standard quiet zone", () => {
    const url = "https://etra.sa/verify/abcd1234567890ab";
    const qr = verificationQr(url);
    expect(qr.size).toBeGreaterThanOrEqual(21);
    const svg = Buffer.from(
      verificationQrDataUrl(url).split(",")[1]!,
      "base64",
    ).toString();
    expect(svg).toContain(`viewBox="0 0 ${qr.size + 8} ${qr.size + 8}"`);
    expect(svg).toContain('fill="#fff"');
    expect(verificationQrDataUrl(url)).not.toBe(
      verificationQrDataUrl("https://etra.sa/verify/other"),
    );
  });

  it("rejects executable schemes in verification links", () => {
    expect(() => verificationQr("javascript:alert(1)")).toThrow();
  });

  it("preserves every character of a long identity without ellipses", () => {
    const font = {
      widthOfTextAtSize: (value: string, size: number) =>
        value.length * size * 0.55,
    };
    const name =
      "عبدالرحمن بن محمد بن عبدالله بن عبدالعزيز آل عبدالرحمن الطويل";
    const result = layoutCertificateText(font as never, name, 30, 340);
    expect(result.lines.join(" ")).toBe(name);
    expect(result.lines).toHaveLength(2);
    expect(result.lines.some((line) => line.includes("…"))).toBe(false);
  });
});
