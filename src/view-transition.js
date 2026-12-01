// Camera flight between the overhead view and the driver's seat.
// `progress` runs 0 → 1 over the flight; `driverness` is how far the camera is toward the seat (0 overhead, 1 seat).

// Smoothstep: soft at both ends, but without the long creep of steeper curves, so neither end lingers.
export const ease = (t) => t * t * (3 - 2 * t);

export function startTransition(current, toDriver) {
  // The curve is symmetric, so turning around mid-flight just mirrors the progress: the camera continues from where it is.
  return { toDriver, progress: current ? 1 - current.progress : 0 };
}

export function advanceTransition(transition, dt, seconds) {
  transition.progress = Math.min(transition.progress + dt / seconds, 1);
  const eased = ease(transition.progress);
  return { driverness: transition.toDriver ? eased : 1 - eased, done: transition.progress === 1 };
}

// Quadratic Bézier: from `a` to `b`, pulled toward `control` on the way.
export function curvePoint(a, control, b, t, target) {
  const u = 1 - t;
  return target.set(
    u * u * a.x + 2 * u * t * control.x + t * t * b.x,
    u * u * a.y + 2 * u * t * control.y + t * t * b.y,
    u * u * a.z + 2 * u * t * control.z + t * t * b.z,
  );
}
