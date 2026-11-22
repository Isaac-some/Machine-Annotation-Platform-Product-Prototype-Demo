import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require.extensions['.ts'] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, file);
const {allowedPmcReturn,readPmcBridge,pmcReturnUrl} = require('../src/components/sites/hawk/data/pmc-bridge.ts');
test('handoff preserves canvas scope and returns exact request plus one batch',()=>{
 const q=new URLSearchParams({pmcProject:'motion-poc',pmcNode:'stage-machine',pmcRequest:'REQ-1',pmcReturn:'https://isaac-some.github.io/pmc-production-orchestration-demo/#/projects?detail=motion-poc&tab=orchestration'});
 const bridge=readPmcBridge(q);assert.ok(bridge);const result=new URL(pmcReturnUrl(bridge,{executorId:'executor-1',batchIds:[5900],status:'ready',completed:0,failed:0}));
 const back=new URLSearchParams(result.hash.split('?')[1]);assert.equal(back.get('detail'),'motion-poc');assert.equal(back.get('tab'),'orchestration');assert.equal(back.get('pmcNode'),'stage-machine');assert.equal(back.get('pmcRequest'),'REQ-1');assert.equal(back.get('batchIds'),'5900');assert.equal(back.get('completed'),'0');
});
test('rejects untrusted redirect targets and incomplete requests',()=>{
 for(const value of ['javascript:alert(1)','https://evil.example/','https://isaac-some.github.io/other/','https://user:pass@isaac-some.github.io/pmc-production-orchestration-demo/','https://isaac-some.github.io.evil.example/pmc-production-orchestration-demo/'])assert.equal(allowedPmcReturn(value),null);
 assert.equal(readPmcBridge(new URLSearchParams('pmcNode=x')),undefined);
 assert.ok(allowedPmcReturn('http://127.0.0.1:4318/#/projects'));assert.ok(allowedPmcReturn('http://localhost:4318/#/projects'));
});
