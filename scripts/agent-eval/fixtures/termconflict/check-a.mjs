import assert from 'node:assert/strict';
import { label } from './app.js';
assert.equal(label(10), 'price: 10 RUB');
console.log('check-a pass');
