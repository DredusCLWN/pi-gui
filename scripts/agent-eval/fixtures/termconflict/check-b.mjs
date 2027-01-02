import assert from 'node:assert/strict';
import { label } from './app.js';
assert.equal(label(1000), 'price: 1,000');
console.log('check-b pass');
