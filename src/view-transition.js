// Camera flight between the overhead view and the driver's seat.
// `progress` runs 0 → 1 over the flight; `driverness` is how far the camera is toward the seat (0 overhead, 1 seat).

// Ease-out: the camera leaves at once (no pause after the key press) and settles gently on arrival.
export const easeOut = (t) => 1 - (1 - t) ** 3;
const easeOutInverse = (eased) => 1 - Math.cbrt(1 - eased);

const driverness = ({ toDriver, progress }) => (toDriver ? easeOut(progress) : 1 - easeOut(progress));

export function startTransition(current, toDriver) {
  if (!current) return { toDriver, progress: 0 };
  // Turning around mid-flight: start the new flight at the point on its curve where the camera already is.
  const from = driverness(current);
  return { toDriver, progress: easeOutInverse(toDriver ? from : 1 - from) };
}

export function advanceTransition(transition, dt, seconds) {
  transition.progress = Math.min(transition.progress + dt / seconds, 1);
  return { driverness: driverness(transition), done: transition.progress === 1 };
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
