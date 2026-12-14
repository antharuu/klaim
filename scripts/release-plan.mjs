import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const parts = version => version.split('.').map(Number);
const compare = (a, b) => {
    const right = parts(b);
    return parts(a).reduce((result, value, index) => result || value - right[index], 0);
};

export function nextVersion(current, published, mode) {
    if (!stable.test(current) || !['auto', 'patch', 'minor', 'major'].includes(mode)) {
        throw new Error('Invalid release version or mode.');
    }
    const latest = published.filter(value => stable.test(value)).sort(compare).at(-1) ?? '0.0.0';
    if (mode === 'auto' && compare(current, latest) > 0) return current;
    // Do not skip a manually prepared, unpublished minor or major.
    const [major, minor, patch] = parts(compare(current, latest) > 0 ? current : latest);
    if (mode === 'major') return `${major + 1}.0.0`;
    if (mode === 'minor') return `${major}.${minor + 1}.0`;
    return `${major}.${minor}.${patch + 1}`;
}

const marker = id => `Klaim release run ${id}`;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

const registries = {
    npm: 'https://registry.npmjs.org/klaim',
    jsr: 'https://jsr.io/@antharuu/klaim/meta.json'
};
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function readRegistry(name, request = fetch) {
    const response = await request(registries[name], { signal: AbortSignal.timeout(15000), cache: 'no-store' });
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    const metadata = await response.json();
    if (!metadata?.versions || typeof metadata.versions !== 'object' || Array.isArray(metadata.versions)) {
        throw new Error(`${name}: unexpected registry metadata`);
    }
    return metadata.versions;
}

export async function registryVersions() {
    // Planning and pre-publish checks still fail closed if either registry is unavailable.
    const readWithRetry = async name => {
        for (let attempt = 0; ; attempt++) {
            try {
                return await readRegistry(name);
            } catch (error) {
                if (attempt === 2) throw error;
                await pause(2000);
            }
        }
    };
    const [npm, jsr] = await Promise.all(['npm', 'jsr'].map(readWithRetry));
    return { npm, jsr };
}

export async function confirmRegistryVisibility(version, {
    request = fetch, wait = pause, report = console.log, attempts = 12
} = {}) {
    if (!stable.test(version)) throw new Error('Invalid package version.');
    let summary;
    for (let attempt = 1; attempt <= attempts; attempt++) {
        const results = await Promise.allSettled(['npm', 'jsr'].map(name => readRegistry(name, request)));
        const describe = result => result.status === 'rejected' ? 'check failed'
            : Boolean(result.value[version]) ? 'visible' : 'not visible';
        const [npm, jsr] = results.map(describe);
        summary = `npm: ${npm}; JSR: ${jsr}`;
        report(`Visibility for v${version} (attempt ${attempt}/${attempts}): ${summary}`);
        // Require two fresh successful observations in the same round.
        if (npm === 'visible' && jsr === 'visible') return;
        if (attempt < attempts) await wait(10000);
    }
    throw new Error(`Could not confirm v${version} on both registries (${summary}). Re-run all jobs to resume this release.`);
}

export function prepareVersion(version) {
    if (!stable.test(version)) throw new Error('Invalid package version.');
    for (const file of ['package.json', 'package-lock.json']) {
        const data = JSON.parse(readFileSync(file, 'utf8'));
        data.version = version;
        if (file === 'package-lock.json') data.packages[''].version = version;
        writeFileSync(file, JSON.stringify(data, null, file === 'package.json' ? 4 : 2) + '\n');
    }
}

async function github() {
    const [action, input = 'auto'] = process.argv.slice(2);
    if (action === 'version') return prepareVersion(input);
    if (action === 'confirm') return confirmRegistryVisibility(input);
    if (action === 'probe') {
        if (!stable.test(input)) throw new Error('Invalid package version.');
        const { npm, jsr } = await registryVersions();
        appendFileSync(process.env.GITHUB_OUTPUT, `npm=${Boolean(npm[input])}\njsr=${Boolean(jsr[input])}\n`);
        return;
    }
    if (action !== 'plan') throw new Error('Expected plan, probe, confirm, or version.');
    const current = JSON.parse(readFileSync('package.json', 'utf8')).version;
    const deno = JSON.parse(readFileSync('deno.json', 'utf8')).version;
    if (current !== deno || !stable.test(current)) throw new Error('npm and Deno manifest versions must match.');
    const tags = git('tag', '--list', 'v*').split('\n').filter(tag => stable.test(tag.slice(1)))
        .sort((a, b) => compare(a.slice(1), b.slice(1)));
    const owned = tags.find(tag => git('for-each-ref', '--format=%(contents:subject)', `refs/tags/${tag}`) === marker(process.env.GITHUB_RUN_ID));
    const latest = tags.at(-1);
    const { npm, jsr } = await registryVersions();
    const released = tag => {
        const succeeded = execFileSync('gh', ['release', 'view', tag, '--repo', process.env.GITHUB_REPOSITORY, '--json', 'isDraft'], { encoding: 'utf8' });
        if (JSON.parse(succeeded).isDraft) throw new Error(`${tag} is still a draft release.`);
    };
    let version = '';
    if (owned) {
        if (owned !== latest || git('rev-list', '-n', '1', owned) !== git('rev-parse', 'HEAD')) {
            throw new Error('Release reservation differs from this commit or a newer release exists.');
        }
        version = owned.slice(1);
    } else {
        const governed = latest && git('for-each-ref', '--format=%(contents:subject)', `refs/tags/${latest}`).startsWith('Klaim release run ');
        if (governed) {
            // If publication stopped after reserving a tag, rerun that workflow before a new release.
            released(latest);
            const sha = git('rev-list', '-n', '1', latest);
            if (input === 'auto' && sha === git('rev-parse', 'HEAD')) {
                appendFileSync(process.env.GITHUB_OUTPUT, 'version=\n');
                return;
            }
            git('merge-base', '--is-ancestor', sha, 'HEAD');
        }
        version = nextVersion(current, [...tags.map(tag => tag.slice(1)), ...Object.keys(npm), ...Object.keys(jsr)], input);
    }
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nreserved=${Boolean(owned)}\nnpm=${Boolean(npm[version])}\njsr=${Boolean(jsr[version])}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await github();
