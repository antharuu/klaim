import assert from 'node:assert/strict';
import test from 'node:test';
import { nextVersion } from './release-plan.mjs';

test('bootstrap keeps the version already prepared in the manifests', () => {
    assert.equal(nextVersion('2.1.0', ['2.0.0', '3.0.0-alpha.1'], 'auto'), '2.1.0');
});
test('later automatic releases increment the highest published stable patch', () => {
    assert.equal(nextVersion('2.1.0', ['2.1.9', '2.1.10'], 'auto'), '2.1.11');
});
test('manual releases can override the next version', () => {
    assert.equal(nextVersion('2.1.0', ['2.1.11'], 'minor'), '2.2.0');
    assert.equal(nextVersion('2.1.0', ['2.1.11'], 'major'), '3.0.0');
    assert.equal(nextVersion('2.1.0', ['2.1.11'], 'patch'), '2.1.12');
});
test('unexpected modes and manifest values are rejected', () => {
    assert.throws(() => nextVersion('2.1.0-beta.1', [], 'auto'));
    assert.throws(() => nextVersion('2.1.0', [], 'invalid'));
});
