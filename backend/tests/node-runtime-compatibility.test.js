const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const jwt = require('jsonwebtoken');

test('Node.js 26 runtime and JWT signing/verification are compatible', () => {
  assert.equal(Number(process.versions.node.split('.')[0]), 26, 'Run this CRM with Node.js 26.x');

  const secret = randomBytes(32);
  const token = jwt.sign({ sub: 'compliance-mate-node26-smoke-test' }, secret, { expiresIn: '60s' });
  const decoded = jwt.verify(token, secret);

  assert.equal(decoded.sub, 'compliance-mate-node26-smoke-test');
});
