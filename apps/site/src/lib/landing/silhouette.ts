export const silhouette = (
  width: number,
  bar: number,
  depth: number,
  trailing: number,
  origin: number,
  inset: number,
) => {
  const radius = 15.4 - inset;
  const expanded = Math.min(1, depth / 70);
  const corner = radius + 14 * expanded;
  const waist = Math.min(depth * 0.08, 10) * Math.max(-0.42, Math.min(1, (width - 720) / 200));
  const right = width - inset;
  const edge = bar - inset;
  const bottom = edge + depth;
  const wave = Math.max(-depth * 0.4, Math.min(depth * 0.65, depth - trailing));
  const shelf = Math.min(42, width * 0.04) * expanded;
  const end = bottom - wave;
  const crest = Math.max(width * origin, corner * 2);
  const neck = edge - radius;
  const right_span = end - corner - neck;
  const left_span = bottom + shelf - corner - neck;
  return [
    `M ${inset} 15.4 Q ${inset} ${inset} 15.4 ${inset}`,
    `H ${width - 15.4} Q ${right} ${inset} ${right} 15.4`,
    `V ${neck}`,
    `C ${right} ${neck + right_span * 0.28}, ${right - waist} ${neck + right_span * 0.27}, ${right - waist} ${neck + right_span * 0.5}`,
    `S ${right} ${end - corner - right_span * 0.23}, ${right} ${end - corner}`,
    `Q ${right} ${end} ${right - corner} ${end}`,
    `H ${width * 0.78}`,
    `C ${width * 0.62} ${end}, ${crest + width * 0.12} ${bottom + shelf}, ${crest} ${bottom + shelf}`,
    `H ${inset + corner}`,
    `Q ${inset} ${bottom + shelf} ${inset} ${bottom + shelf - corner}`,
    `C ${inset} ${bottom + shelf - corner - left_span * 0.23}, ${inset + waist} ${neck + left_span * 0.73}, ${inset + waist} ${neck + left_span * 0.5}`,
    `S ${inset} ${neck + left_span * 0.28}, ${inset} ${neck} Z`,
  ].join(" ");
};
