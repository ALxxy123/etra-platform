import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const COMPLETION_ARTWORK_WIDTH = 1448;
export const COMPLETION_ARTWORK_HEIGHT = 1086;
let artwork: Buffer | undefined;

/** Versioned local artwork: issued documents never depend on a WhatsApp URL. */
export function loadCompletionArtwork(): Buffer {
  if (artwork) return artwork;
  for (const candidate of [
    resolve(
      process.cwd(),
      "apps/api/assets/certificates/etra-completion-v1.jpeg",
    ),
    resolve(process.cwd(), "assets/certificates/etra-completion-v1.jpeg"),
    join(__dirname, "../../../assets/certificates/etra-completion-v1.jpeg"),
    join(__dirname, "../../../../assets/certificates/etra-completion-v1.jpeg"),
  ]) {
    try {
      artwork = readFileSync(candidate);
      return artwork;
    } catch {
      /* next location */
    }
  }
  throw new Error("قالب شهادة إترا غير موجود في assets/certificates");
}

const fonts = new Map<string, Buffer>();
export function loadCertificateHtmlFont(bold = false, latin = false): Buffer {
  const filename = `NotoSans${latin ? "" : "Arabic"}-${bold ? "Bold" : "Regular"}.ttf`;
  return loadTypefaceFile(filename);
}

/** Compressed web fonts keep a responsive preview small without external requests. */
export function loadCertificateWebFont(bold = false, latin = false): Buffer {
  return loadTypefaceFile(
    `NotoSans${latin ? "" : "Arabic"}-${bold ? "Bold" : "Regular"}.woff2`,
  );
}

function loadTypefaceFile(filename: string): Buffer {
  const cached = fonts.get(filename);
  if (cached) return cached;
  for (const candidate of [
    resolve(process.cwd(), "apps/api/assets/fonts", filename),
    resolve(process.cwd(), "assets/fonts", filename),
    join(__dirname, "../../../assets/fonts", filename),
    join(__dirname, "../../../../assets/fonts", filename),
  ]) {
    try {
      const value = readFileSync(candidate);
      fonts.set(filename, value);
      return value;
    } catch {
      /* next location */
    }
  }
  throw new Error("خط شهادة إترا غير موجود");
}
