import test from 'node:test';
import assert from 'node:assert/strict';
import { selectedAiStatus, insufficientDeviceRam, modelMemoryHint } from '../src/features/ai/modelPresentation.ts';

const local = {title:'Qwen3 0.6B',engine:'LiteRT-LM',state:'installed',selected:true,
  minAvailableMb:1400,totalMemoryMb:4096,memoryReady:true};
test('AI actions follow the verified default, even when Nano is unavailable', () => {
  assert.equal(selectedAiStatus(local).status, 'available');
  assert.equal(selectedAiStatus(local).title, local.title);
  assert.equal(selectedAiStatus({ ...local, engine:'AICore', state:'available' }).status, 'available');
  for (const model of [null, {...local,selected:false}, {...local,state:'verifying'},
    {...local,state:'error'}, {...local,memoryReady:undefined}, {...local,memoryReady:false},
    {...local,engine:'AICore',state:'downloadable'}]) {
    assert.equal(selectedAiStatus(model).status, 'unavailable');
  }
});
test('temporary pressure and insufficient physical RAM have separate guidance', () => {
  assert.match(modelMemoryHint({...local,memoryReady:false}),/다른 앱을 닫/);
  const small={...local,totalMemoryMb:1024};
  assert.equal(insufficientDeviceRam(small),true);
  assert.equal(insufficientDeviceRam({...local,totalMemoryMb:0}),false);
  assert.match(modelMemoryHint(small),/기기 전체 RAM/);
  assert.equal(selectedAiStatus(small).status,'unavailable');
});
