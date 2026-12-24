// Everything the environment may spend, by ctx.quality. The sun, colours, tower shapes and the height used for play are the same on all.
//   scale: cloud rays per screen pixel edge. steps: longest ray. fine: smallest octaves of detail. relight: metres between light samples.
//   field, light, lobe: sizes of the baked volumes. shaft: sunlit-air atlas tile. msaa: samples on objects. sky: high-cloud panorama. bloom: levels.
export const QUALITY = {
  high: { scale: 0.365, steps: 130, fine: 2, relight: 12, field: [1024, 128], light: [512, 88], lobe: 128, shaft: [160, 90], msaa: 4, sky: [4096, 768], bloom: 7 },
  medium: { scale: 0.285, steps: 128, fine: 1, relight: 18, field: [1024, 112], light: [512, 72], lobe: 128, shaft: [128, 72], msaa: 2, sky: [3072, 576], bloom: 5 },
  low: { scale: 0.24, steps: 128, fine: 0, relight: 26, field: [512, 96], light: [256, 56], lobe: 96, shaft: [80, 45], msaa: 2, sky: [2048, 384], bloom: 5 },
};
export const quality = name => QUALITY[name] || QUALITY.high;
