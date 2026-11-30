// Every pixel runs lit, shadowed shading, so a slow GPU is limited by pixel count: trade resolution for frame rate.
const SLOW_FRAME = 1 / 45;
const WINDOW = 1;
const STEP = 0.8;
// Longer gaps are a hidden tab or a one-off hitch, not a slow GPU.
const IGNORE_FRAME = 0.25;

// Steps the pixel ratio down while frames stay slow over a one-second window; never steps back up,
// since at a vsync-capped frame rate there is no way to tell if a higher resolution would still fit.
export function createResolutionGovernor({ max, min }) {
  let ratio = max;
  let elapsed = 0;
  let frames = 0;
  return (frameSeconds) => {
    if (frameSeconds > IGNORE_FRAME || ratio <= min) return null;
    elapsed += frameSeconds;
    frames++;
    if (elapsed < WINDOW) return null;
    const slow = elapsed / frames > SLOW_FRAME;
    elapsed = 0;
    frames = 0;
    if (!slow) return null;
    ratio = Math.max(min, ratio * STEP);
    return ratio;
  };
}
