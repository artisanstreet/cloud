export const horizon_line = 0.54;
export const horizon_bend = 0.16;
export const horizon_tilt = 18;
export const horizon_perspective = 1.6;

const shader_unit = (width: number, height: number) => Math.min(width, height * 1.4);

export const parallel_arc = (width: number, height: number, lift: number) => {
  const half = width / 2;
  const crest = horizon_line * height - lift;
  const drop = (horizon_bend * half * half) / shader_unit(width, height);
  return `M 0 ${crest + drop} Q ${half} ${crest - drop} ${width} ${crest + drop}`;
};
