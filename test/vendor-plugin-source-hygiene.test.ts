// Guard: project code and user-facing docs must not record reverse-engineering
// details, internal module names, function addresses or vendor binary symbols.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const BANNED = [
  /tch_(?:kernal|pipewire|PipeBase|elevation|siteplan|structure|public|interior|initstart)/,
  /\bRVA\b/,
  /reverse[- ]engineer/i,
  /反编译|逆向/,
  /\bGhidra\b/,
  /\bVS2012\b|\bObjectARX\b|\bYacrTchGen\b|\bAcRx\b/,
  /\bdwgInFields\b/,
  /\bExplodeOrDraw(?:2|3)d\b/,
  /\bDraw(?:PlanView|MainFacadeView|SideElevationView|MainSect|LeftSect|CirclePlan2|CircleMainSect2|CircleLeftSect2|CircleSect0|PumpBlock|Mesh|LeaderLineDim|LeaderCircleDim)\b/,
  /\bGet(?:PolyCurve|VertSlabPoly)\b/,
  /tangent-re\/work/,
  /\+0x[0-9a-fA-F]{2,}/,
  /TDb[A-Za-z0-9_]+::[A-Za-z0-9_]+/,
];

function filesUnder(dir: string, extensions: string[]): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (extensions.some(ext => entry.name.endsWith(ext))) out.push(full);
    }
  };
  walk(dir);
  return out;
}

test('plugin source, docs and fixture notes carry no reverse-engineering traces', () => {
  const root = ROOT;
  const files = [
    ...filesUnder(path.join(root, 'src'), ['.ts']),
    ...filesUnder(path.join(root, 'docs'), ['.md']),
    path.join(root, 'README.md'),
    ...filesUnder(path.join(root, 'fixtures'), ['.md', '.json']),
  ];
  const hits: string[] = [];
  for (const file of files) {
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split('\n');
    lines.forEach((line, index) => {
      for (const pattern of BANNED) {
        if (pattern.test(line)) {
          hits.push(`${path.relative(root, file)}:${index + 1}: ${line.trim()}`);
          break;
        }
      }
    });
  }
  assert.deepEqual(hits, [], `internal references found:\n${hits.join('\n')}`);
});
