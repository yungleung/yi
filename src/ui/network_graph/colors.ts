/**
 * Convert daisyUI theme colors to the sRGB strings Cytoscape can render.
 *
 * Example: `srgbColor('oklch(86.133% 0.141 139.549)')` returns
 * `rgb(159, 232, 141)` on the current theme; passing the raw OKLCH string to
 * Cytoscape would fall back to gray.
 *
 * May import: nothing. Upholds: graph colors preserve the browser-computed
 * theme value instead of silently losing it in Cytoscape's canvas parser.
 */

const encode = (channel: number): number => {
  const clamped = Math.max(0, Math.min(1, channel));
  return clamped <= 0.0031308
    ? 12.92 * clamped
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
};

function linearFromOklab(lightness: number, a: number, b: number): number[] {
  const lPrime = lightness + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = lightness - 0.1055613458 * a - 0.0638541728 * b;
  const sPrime = lightness - 0.0894841775 * a - 1.291485548 * b;
  const l = lPrime ** 3;
  const m = mPrime ** 3;
  const s = sPrime ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ];
}

function rgbString(linear: readonly number[]): string {
  const channels = linear.map((channel) => Math.round(encode(channel) * 255));
  return `rgb(${channels.join(', ')})`;
}

/** Converts OKLCH/OKLab theme values to RGB; other CSS colors pass through. */
export function srgbColor(value: string): string {
  const oklch = /^oklch\(\s*(-?[\d.]+)(%?)\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(value);
  if (oklch) {
    const lightness = Number(oklch[1]) / (oklch[2] === '%' ? 100 : 1);
    const chroma = Number(oklch[3]);
    const hue = (Number(oklch[4]) * Math.PI) / 180;
    return rgbString(
      linearFromOklab(lightness, chroma * Math.cos(hue), chroma * Math.sin(hue))
    );
  }
  const oklab = /^oklab\(\s*(-?[\d.]+)(%?)\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(value);
  if (oklab) {
    return rgbString(
      linearFromOklab(
        Number(oklab[1]) / (oklab[2] === '%' ? 100 : 1),
        Number(oklab[3]),
        Number(oklab[4])
      )
    );
  }
  return value;
}
