'use strict';

const {execFileSync, spawnSync} = require('node:child_process');
const {existsSync, readFileSync, writeFileSync} = require('node:fs');

const git = (...args) => execFileSync('git', args, {encoding: 'utf8'}).trim();
const args = process.argv.slice(2);
const setting = args[0] === '--set';
if (!(args.length === 0 || (args.length === 1 && args[0] === '--advance') ||
      (setting && args.length === 2))) {
  throw new Error('Usage: update-version.cjs [--advance | --set vMAJOR.MINOR[.PATCH]]');
}
if (!setting) {
  const staged = spawnSync('git', ['diff', '--cached', '--quiet', '--', 'index.html', 'images']);
  if (staged.status === 0) process.exit(0);
  if (staged.status !== 1) throw new Error('Cannot inspect staged application changes.');
}

function parse(value) {
  const match = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/.exec(value);
  if (!match) throw new Error('Invalid app version: ' + value);
  const parts = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
  if (!parts.every(Number.isSafeInteger)) throw new Error('App version is too large.');
  return {value, parts};
}
function readVersion(source) {
  const match = /^document\.getElementById\("appVersion"\)\.textContent = "([^"]+)";$/.exec(source.trim());
  if (!match) throw new Error('Cannot read generated app version.');
  return parse(match[1]);
}
function compare(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a.parts[i] !== b.parts[i]) return Math.sign(a.parts[i] - b.parts[i]);
  }
  return 0;
}
function increment(version) {
  const [major, minor, patch] = version.parts;
  return parse(`v${major}.${minor}.${patch + 1}`);
}

const file = 'version.js';
const hasPrevious = spawnSync('git', ['cat-file', '-e', 'HEAD:' + file], {stdio: 'ignore'}).status === 0;
const previous = hasPrevious ? readVersion(git('show', 'HEAD:' + file)) : parse('v1.0.0');
const working = existsSync(file) ? readVersion(readFileSync(file, 'utf8')) : previous;
if (compare(working, previous) < 0) throw new Error('App version must not decrease.');
let next = hasPrevious ? increment(previous) : previous;
if (compare(working, next) >= 0) next = working;
if (args[0] === '--advance') next = increment(working);
if (setting) {
  next = parse(args[1]);
  if (compare(next, working) < 0 || compare(next, previous) < 0) {
    throw new Error('App version must not decrease.');
  }
}
writeFileSync(file, `document.getElementById("appVersion").textContent = "${next.value}";\n`);
git('add', '--', file);
