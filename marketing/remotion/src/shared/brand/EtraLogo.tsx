import React from 'react';
import { Img, staticFile } from 'remotion';

/**
 * Official ETRA wordmark. Source: apps/web/public/ETRA-logo.pdf (Inkscape vector),
 * converted 1:1 to SVG with pdftocairo. The only change in etra-logo-wordmark.svg is the
 * removal of the black canvas rectangle and a tighter viewBox — paths and gradient untouched.
 * Never stretch: only `height` is set, width follows the 496:128 aspect ratio.
 */
export const ETRA_LOGO_RATIO = 496 / 128;

export const EtraLogo: React.FC<{ height: number; style?: React.CSSProperties }> = ({ height, style }) => (
  <Img
    src={staticFile('assets/etra/etra-logo-wordmark.svg')}
    style={{ height, width: height * ETRA_LOGO_RATIO, display: 'block', ...style }}
  />
);
