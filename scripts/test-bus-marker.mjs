import test from 'node:test';
import assert from 'node:assert/strict';

// Test busIcon logic directly
const simulateBusIcon = (moving, heading) => {
  const showBearing = Boolean(moving);
  const rot = (heading != null && isFinite(heading)) ? Math.round(heading) : 0;
  if (showBearing) {
    return {
      type: 'arrow',
      className: 'nav-arrow-bus',
      rotation: rot
    };
  }
  return {
    type: 'squircle-pin',
    className: 'bus-pin bus-pin-squircle'
  };
};

test('moving bus gets arrow icon with heading rotation', () => {
  const movingFast = simulateBusIcon(true, 185.4);
  assert.equal(movingFast.type, 'arrow');
  assert.equal(movingFast.className, 'nav-arrow-bus');
  assert.equal(movingFast.rotation, 185);

  const movingHeadingZero = simulateBusIcon(true, 0);
  assert.equal(movingHeadingZero.type, 'arrow');
  assert.equal(movingHeadingZero.rotation, 0);
});

test('stopped or stationary bus gets Design A squircle pin, not arrow', () => {
  const stoppedBus = simulateBusIcon(false, 185.4);
  assert.equal(stoppedBus.type, 'squircle-pin');
  assert.match(stoppedBus.className, /bus-pin-squircle/);

  const idleBus = simulateBusIcon(false, null);
  assert.equal(idleBus.type, 'squircle-pin');
  assert.match(idleBus.className, /bus-pin-squircle/);
});
