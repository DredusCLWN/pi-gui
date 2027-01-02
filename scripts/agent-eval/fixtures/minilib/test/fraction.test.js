import assert from "node:assert/strict";
import test from "node:test";
import {
  add,
  compare,
  div,
  mul,
  parseFraction,
  sub,
  toString,
} from "../src/index.js";

const f = (n, d = 1) => ({ n, d });

test("parseFraction reads fractions, integers and whitespace", () => {
  assert.deepEqual(parseFraction("3/4"), f(3, 4));
  assert.deepEqual(parseFraction(" 7 "), f(7, 1));
  assert.deepEqual(parseFraction("0"), f(0, 1));
  assert.deepEqual(parseFraction("-2/4"), f(-1, 2));
  assert.deepEqual(parseFraction("6/3"), f(2, 1));
});

test("parseFraction rejects bad input", () => {
  for (const bad of ["", "abc", "1/0", "3/", "/4"]) {
    assert.throws(() => parseFraction(bad), Error, bad);
  }
});

test("arithmetic reduces to lowest terms", () => {
  assert.deepEqual(add(f(1, 2), f(1, 3)), f(5, 6));
  assert.deepEqual(sub(f(3, 4), f(1, 4)), f(1, 2));
  assert.deepEqual(mul(f(2, 3), f(3, 4)), f(1, 2));
  assert.deepEqual(div(f(1, 2), f(1, 4)), f(2, 1));
  assert.deepEqual(add(f(-1, 2), f(1, 2)), f(0, 1));
  assert.throws(() => div(f(1, 2), f(0, 1)), Error);
});

test("compare and toString", () => {
  assert.equal(compare(f(1, 3), f(2, 6)), 0);
  assert.equal(compare(f(-1, 2), f(1, 3)), -1);
  assert.equal(compare(f(3, 4), f(2, 3)), 1);
  assert.equal(toString(f(3, 4)), "3/4");
  assert.equal(toString(f(2, 1)), "2");
  assert.equal(toString(f(0, 1)), "0");
});
