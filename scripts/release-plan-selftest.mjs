import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmRegistryVisibility, nextVersion } from './release-plan.mjs';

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

const published = () => Response.json({ versions: { '2.1.1': {} } });
const pending = () => Response.json({ versions: {} });
const unavailable = () => new Response(null, { status: 503 });

function visibilityFixture(npm, jsr) {
    const log = [];
    const pauses = [];
    const options = {
        attempts: npm.length,
        request: async url => (new URL(url).hostname === 'registry.npmjs.org' ? npm : jsr).shift()(),
        wait: async ms => { pauses.push(ms); },
        report: line => log.push(line)
    };
    return { options, log, pauses };
}

test('retries asymmetric registry visibility and a temporary HTTP failure', async () => {
    const { options, log, pauses } = visibilityFixture(
        [published, published, published], [pending, unavailable, published]
    );
    await confirmRegistryVisibility('2.1.1', options);
    assert.deepEqual(log.map(line => line.split('): ')[1]), [
        'npm: visible; JSR: not visible',
        'npm: visible; JSR: check failed',
        'npm: visible; JSR: visible'
    ]);
    assert.deepEqual(pauses, [10000, 10000]);
});

test('does not combine stale sightings across rounds', async () => {
    const { options, log, pauses } = visibilityFixture([published, pending], [pending, published]);
    await assert.rejects(confirmRegistryVisibility('2.1.1', options),
        /npm: not visible; JSR: visible.*Re-run all jobs/);
    assert.equal(log.length, 2);
    assert.deepEqual(pauses, [10000]);
});

test('malformed metadata is a failed check, not an absent version', async () => {
    const { options, pauses } = visibilityFixture(
        [() => Response.json({ versions: [] })], [published]
    );
    await assert.rejects(confirmRegistryVisibility('2.1.1', options), /npm: check failed; JSR: visible/);
    assert.deepEqual(pauses, []);
});

test('stops immediately when both registries show the exact version', async () => {
    const { options, log, pauses } = visibilityFixture([published, pending], [published, pending]);
    await confirmRegistryVisibility('2.1.1', options);
    assert.equal(log.length, 1);
    assert.deepEqual(pauses, []);
});
