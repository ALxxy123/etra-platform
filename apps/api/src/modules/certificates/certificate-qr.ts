import QRCode from "qrcode";

/** A full four-module quiet zone is retained in HTML and PDF. */
export function verificationQr(url: string) {
  const parsed = new URL(url);
  if (!["https:", "http:"].includes(parsed.protocol) || url.length > 2048) {
    throw new Error("رابط تحقق الشهادة غير صالح");
  }
  return QRCode.create(url, { errorCorrectionLevel: "M" }).modules;
}

export function verificationQrDataUrl(url: string): string {
  const modules = verificationQr(url);
  const edge = modules.size + 8;
  let cells = "";
  for (let row = 0; row < modules.size; row++) {
    for (let column = 0; column < modules.size; column++) {
      if (modules.get(row, column))
        cells += `M${column + 4},${row + 4}h1v1h-1z`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${edge} ${edge}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${edge}v${edge}H0z"/><path fill="#24114f" d="${cells}"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}
