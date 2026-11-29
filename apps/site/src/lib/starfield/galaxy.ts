import { band_centre, wrap_unit } from "./catalogue.ts";

const lattice = (x: number, y: number, seed: number) => {
  let mixed = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2246822519);
  mixed = Math.imul(mixed ^ (mixed >>> 13), 1274126177);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967296;
};

const fade = (t: number) => t * t * (3 - 2 * t);

const periodic_noise = (x: number, y: number, period: number, seed: number) => {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = fade(x - x0);
  const ty = fade(y - y0);
  const row = (offset: number) => (((y0 + offset) % period) + period) % period;
  const top = lattice(x0, row(0), seed) * (1 - tx) + lattice(x0 + 1, row(0), seed) * tx;
  const bottom = lattice(x0, row(1), seed) * (1 - tx) + lattice(x0 + 1, row(1), seed) * tx;
  return top * (1 - ty) + bottom * ty;
};

const fractal = (u: number, v: number, scale: number, seed: number) =>
  [0, 1, 2, 3].reduce(
    (sum, octave) => {
      const frequency = scale * 2 ** octave;
      return sum + periodic_noise(u * frequency, v * frequency, frequency, seed + octave) * 0.5 ** (octave + 1);
    },
    0,
  ) / 0.9375;

const smoothstep = (low: number, high: number, value: number) => {
  const t = Math.min(Math.max((value - low) / (high - low), 0), 1);
  return t * t * (3 - 2 * t);
};

const halo_colour = [70, 86, 178] as const;
const core_colour = [182, 172, 206] as const;

export const render_galaxy = (width: number, height: number) => {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const v = row / height;
    for (let column = 0; column < width; column++) {
      const u = column / width;
      const offset = wrap_unit(v - band_centre(u) + 0.5) - 0.5;
      const halo = Math.exp(-((offset / 0.13) ** 2));
      const core = Math.exp(-((offset / 0.045) ** 2));
      const mottle = fractal(u, v, 5, 11);
      const sweep = 0.55 + 0.45 * fractal(u, v, 2, 29);
      const lanes = smoothstep(0.5, 0.72, fractal(u, v, 9, 47)) * Math.exp(-((offset / 0.05) ** 2));
      const light = (halo * 0.45 + core * 0.75) * (0.45 + 0.55 * mottle) * sweep * (1 - lanes * 0.8);
      const warmth = core * (1 - lanes);
      const index = (row * width + column) * 4;
      pixels[index] = (halo_colour[0] + (core_colour[0] - halo_colour[0]) * warmth) * light * 0.16;
      pixels[index + 1] = (halo_colour[1] + (core_colour[1] - halo_colour[1]) * warmth) * light * 0.16;
      pixels[index + 2] = (halo_colour[2] + (core_colour[2] - halo_colour[2]) * warmth) * light * 0.16;
      pixels[index + 3] = 255;
    }
  }
  return pixels;
};
