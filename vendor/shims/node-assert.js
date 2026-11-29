/**
 * vendor/shims/node-assert.js
 *
 * Lightweight browser runtime shim for node:assert and node:assert/strict.
 * Resolves Node assertion calls when isomorphic code runs in the browser.
 */

function ok(value, message) {
  if (!value) {
    throw new Error(message || 'Assertion failed');
  }
}

function deepEqual(actual, expected, message) {
  const aStr = JSON.stringify(actual);
  const bStr = JSON.stringify(expected);
  if (aStr !== bStr) {
    throw new Error(message || `Assertion failed: expected ${bStr}, got ${aStr}`);
  }
}

function equal(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(message || `Assertion failed: expected ${expected}, got ${actual}`);
  }
}

function notEqual(actual, expected, message) {
  if (actual === expected) {
    throw new Error(message || `Assertion failed: expected not equal to ${expected}`);
  }
}

const assert = ok;
assert.ok = ok;
assert.equal = equal;
assert.notEqual = notEqual;
assert.strictEqual = equal;
assert.notStrictEqual = notEqual;
assert.deepEqual = deepEqual;
assert.deepStrictEqual = deepEqual;

export default assert;
export {
  ok,
  equal,
  notEqual,
  equal as strictEqual,
  notEqual as notStrictEqual,
  deepEqual,
  deepEqual as deepStrictEqual,
};
