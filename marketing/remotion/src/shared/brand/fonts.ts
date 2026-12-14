import { loadFont } from '@remotion/fonts';
import { staticFile } from 'remotion';

/**
 * Official ETRA typefaces.
 * - Thmanyah Sans: copied unchanged from apps/web/fonts (the platform's self-hosted UI font).
 * - JetBrains Mono: SIL OFL 1.1 (public/fonts/JetBrainsMono-OFL.txt), the platform's code font.
 */
const thmanyah: Array<[string, string]> = [
  ['300', 'thmanyah-sans-light.woff2'],
  ['400', 'thmanyah-sans-regular.woff2'],
  ['500', 'thmanyah-sans-medium.woff2'],
  ['700', 'thmanyah-sans-bold.woff2'],
  ['900', 'thmanyah-sans-black.woff2'],
];
const mono: Array<[string, string]> = [
  ['400', 'jetbrains-mono-latin-400-normal.woff2'],
  ['500', 'jetbrains-mono-latin-500-normal.woff2'],
  ['700', 'jetbrains-mono-latin-700-normal.woff2'],
  ['800', 'jetbrains-mono-latin-800-normal.woff2'],
];

export const fontsReady = Promise.all([
  ...thmanyah.map(([weight, file]) =>
    loadFont({ family: 'Thmanyah Sans', url: staticFile(`fonts/${file}`), weight, display: 'block' }),
  ),
  ...mono.map(([weight, file]) =>
    loadFont({ family: 'JetBrains Mono', url: staticFile(`fonts/${file}`), weight, display: 'block' }),
  ),
]);

export const AR = "'Thmanyah Sans', system-ui, sans-serif";
export const MONO = "'JetBrains Mono', ui-monospace, monospace";
