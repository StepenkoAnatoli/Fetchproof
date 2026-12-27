// A package as Python's zipfile extracts it.
//
// A file of its own, so that `selftest.mjs artifact-python` is a short run that needs Python: the tests of a
// host without it start that run (test/support-policy.test.mjs).

import { execFileSync } from 'node:child_process';
import { test, describe, assert, fs, path, tempDir, requirePython } from './harness.mjs';
import { writeText } from '../lib/core.mjs';
import { createArtifact } from '../lib/artifact.mjs';
import { collectedProject, IDENTITY } from './artifact-fixtures.mjs';

describe('artifact-python');

test('Python extracts a Unicode document under the path declared by the manifest', () => {
  const python = requirePython('Unicode ZIP extraction');
  const root = collectedProject();
  const name = 'docs/über-日本語.md';
  writeText(path.join(root, name), 'Unicode document\n');
  const built = createArtifact({ root, ...IDENTITY });
  const declared = `project/${name}`;
  assert.ok(built.manifest.files.some((entry) => entry.path === declared));
  const dir = tempDir('fp-unicode-zip-');
  const zipFile = path.join(dir, 'package.zip');
  const extractDir = path.join(dir, 'extracted');
  fs.writeFileSync(zipFile, built.bytes);
  const script = 'import json,sys,zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n print(json.dumps(z.namelist()))\n z.extractall(sys.argv[2])\n';
  const names = JSON.parse(execFileSync(python, ['-I', '-c', script, zipFile, extractDir], { encoding: 'utf8' }));
  assert.ok(names.includes(declared), JSON.stringify(names));
  assert.equal(fs.readFileSync(path.join(extractDir, declared), 'utf8'), 'Unicode document\n');
});
