export interface Star {
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly brightness: number;
  readonly radius: number;
  readonly tint: number;
  readonly twinkle_rate: number;
  readonly twinkle_phase: number;
  readonly twinkle_depth: number;
}

export const star_tints = ["#a9bcff", "#c4d2ff", "#e6ecff", "#ffffff", "#fff3e4", "#ffdcb4"] as const;

export const layer_depths = [0, 0.35, 0.7, 1.25] as const;

const tint_weights = [0.06, 0.14, 0.26, 0.32, 0.15, 0.07] as const;

const pixels_per_star = 1300;

const band_share = 0.4;

const band_spread = 0.07;

export const band_tilt = -0.32;

export const band_centre = (x: number) => 0.24 + band_tilt * (x - 0.5);

export const wrap_unit = (value: number) => ((value % 1) + 1) % 1;

export const seeded = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
};

const pick_tint = (roll: number) => {
  const cumulative = tint_weights.reduce<number[]>((sums, weight) => [...sums, (sums.at(-1) ?? 0) + weight], []);
  const index = cumulative.findIndex((edge) => roll < edge);
  return index === -1 ? cumulative.length - 1 : index;
};

const gaussian = (random: () => number) =>
  Math.sqrt(-2 * Math.log(Math.max(random(), 1e-9))) * Math.cos(2 * Math.PI * random());

const pick_depth = (magnitude: number, roll: number) => {
  const nearness = magnitude * 0.6 + roll * 0.4;
  return nearness > 0.62 ? layer_depths[3] : nearness > 0.3 ? layer_depths[2] : layer_depths[1];
};

export const build_catalogue = (width: number, height: number): readonly Star[] => {
  const random = seeded(0x5eed ^ Math.round(width) ^ (Math.round(height) << 12));
  const count = Math.round((width * height) / pixels_per_star);
  return Array.from({ length: count }, () => {
    const magnitude = Math.pow(random(), 9);
    const in_band = random() < band_share;
    const x = random();
    const y = in_band ? wrap_unit(band_centre(x) + gaussian(random) * band_spread) : random();
    const depth = in_band ? layer_depths[0] : pick_depth(magnitude, random());
    return {
      x,
      y,
      depth,
      brightness: (in_band ? 0.09 : 0.12) + magnitude * 0.5,
      radius: (in_band ? 0.3 : 0.35) + magnitude * 0.35 + random() * 0.15,
      tint: pick_tint(random()),
      twinkle_rate: 0.4 + random() * 2.2,
      twinkle_phase: random() * Math.PI * 2,
      twinkle_depth: 0.1 + random() * 0.3,
    };
  });
};

export const star_alpha = (star: Star, seconds: number) => {
  const wave = 0.5 + 0.5 * Math.sin(seconds * star.twinkle_rate + star.twinkle_phase);
  const flicker = 0.5 + 0.5 * Math.sin(seconds * star.twinkle_rate * 2.7 + star.twinkle_phase * 1.9);
  return star.brightness * (1 - star.twinkle_depth * (wave * 0.75 + flicker * 0.25));
};
