import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [destination, version] = process.argv.slice(2);
if (!destination || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Usage: stage-jsr.mjs <empty directory> <version>');
mkdirSync(destination, { recursive: false });
const deno = JSON.parse(readFileSync('deno.json', 'utf8'));
const npm = JSON.parse(readFileSync('package.json', 'utf8'));
const write = (file, value) => writeFileSync(join(destination, file), JSON.stringify(value, null, 2) + '\n');
for (const file of ['LICENSE', 'README.md', 'CHANGELOG.md', 'mod.ts']) copyFileSync(file, join(destination, file));
cpSync('src', join(destination, 'src'), { recursive: true });
write('deno.json', {
    name: deno.name,
    version,
    exports: deno.exports,
    // Use the same override policy as TypeScript in the npm build.
    compilerOptions: { noImplicitOverride: false }
});
write('package.json', { name: npm.name, version, type: npm.type, repository: npm.repository });
