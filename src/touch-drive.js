// Turns a joystick push ("go that way, this hard") into the same input the keyboard produces.
// Angle error at which steering is fully locked.
const FULL_STEER_ANGLE = 0.5;
// A target further behind than this, with the car near a standstill, backs up instead of looping round.
const REVERSE_ANGLE = (3 * Math.PI) / 4;
// Once backing up, keep reversing until the nose is within this of the target, then drive off forwards.
const REVERSE_UNTIL_ANGLE = Math.PI / 3;
const REVERSE_BELOW_SPEED = 2;
const BOOST_PUSH = 0.95;

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function driveToward(state, targetHeading, push) {
  const error = wrapAngle(targetHeading - state.heading);
  const reverse = state.speed < REVERSE_BELOW_SPEED
    && (Math.abs(error) > REVERSE_ANGLE || (state.speed < 0 && Math.abs(error) > REVERSE_UNTIL_ANGLE));
  // Rolling backwards turns the nose the opposite way, so the steer flips with the direction of travel.
  const steer = Math.max(-1, Math.min(1, error / FULL_STEER_ANGLE)) * (state.speed < 0 ? -1 : 1);
  return {
    forward: reverse ? 0 : push,
    backward: reverse ? push : 0,
    left: Math.max(steer, 0),
    right: Math.max(-steer, 0),
    boost: !reverse && push >= BOOST_PUSH ? 1 : 0,
  };
}

// From the driver's seat the stick is a plain gamepad stick: up/down is throttle/reverse, sideways steers.
// x, y are the stick's offset from centre in -1..1, screen axes (y grows downward).
export function stickAsGamepad(x, y) {
  const forward = Math.max(-y, 0);
  return {
    forward,
    backward: Math.max(y, 0),
    left: Math.max(-x, 0),
    right: Math.max(x, 0),
    boost: forward >= BOOST_PUSH ? 1 : 0,
  };
}
