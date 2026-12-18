import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);

function makeWindow() {
  const window = Object.assign(new EventTarget(), { frames: [], location: { origin: 'http://localhost:4178', href: 'http://localhost:4178/hawk/project/' } });
  window.top = window;
  return window;
}

test('demo state stays available during navigation but starts fresh on reload, without persistent storage', async () => {
  global.window = makeWindow();
  global.localStorage = { getItem() { throw new Error('Persistent storage must not be read'); }, setItem() { throw new Error('Persistent storage must not be written'); } };
  global.indexedDB = { open() { throw new Error('Persistent database must not be opened'); } };
  const path = '../src/components/sites/hawk/data/local-workspace.ts';
  const api = require(path);
  const storage = require('../src/lib/demo-storage.ts');
  const start = api.readWorkspace();
  const marker = { ...start.projects[0], id: 987654, name: '仅本轮演示' };
  assert.equal(await api.writeWorkspace({ ...start, projects: [marker, ...start.projects] }), true);
  assert.equal(api.readWorkspace().projects[0].name, '仅本轮演示');
  assert.equal(JSON.parse(storage.demoStorage.getItem(api.WORKSPACE_KEY)).projects[0].name, '仅本轮演示');
  const root = global.window;
  global.window = { top: root, location: root.location, frames: [] };
  assert.equal(JSON.parse(storage.demoStorage.getItem(api.WORKSPACE_KEY)).projects[0].name, '仅本轮演示');

  // A document reload creates a new window and a new module instance.
  global.window = makeWindow();
  delete require.cache[require.resolve(path)];
  const fresh = require(path);
  assert.equal(fresh.readWorkspace().projects.some(project => project.id === marker.id), false);
  assert.equal(storage.demoStorage.getItem(api.WORKSPACE_KEY), null);
});
