import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve, join} from 'node:path';
import {randomUUID, createHash} from 'node:crypto';
import {createNativeCampaignPorts, freezeHandoff, runHierarchicalTrial} from '@vpr/experiments';
import {fixture} from './fixtures/evidence.mjs';
const available = async (provider, models) => ({
  provider, status: 'ready', quota: 'available', observedAt: new Date().toISOString(), accountKey: 'test',
  models: models.map(m => ({model: m.model, supportedEfforts: ['medium'], access: 'listed'})), inferenceTokens: 0, reason: 'fixture'
});
test('native campaign requires approval and verifies an isolated workspace, model and context pack before invoking', async () => {
  const root = resolve('.tmp/experiment-review/native-adapter-' + randomUUID()); await mkdir(root, {recursive: true});
  const workspace = join(root, 'cell'); await mkdir(workspace);
  const frozenRoot = join(root, 'frozen'); await mkdir(frozenRoot);
  const packData = JSON.stringify({schemaVersion: 1, storyId: 'story_1', taskId: 'task_1', commit: 'fixture',
    createdAt: '2026-11-19T00:00:00Z', files: [], pending: [], totalBytes: 0});
  const pack = join(root, 'pack.json'); await writeFile(pack, packData);
  const packHash = createHash('sha256').update(packData).digest('hex');
  let calls = 0;
  const options = {isolatedRoot: root, frozenRoot, receiptDirectory: join(root, 'receipts'), contextPackPath: pack,
    contextPack: {id: 'pack-1', sha256: packHash}, requirements: 'Fix ledger identity',
    features: fixture().features, allowedProviders: ['claude'],
    models: [{id: 'h', provider: 'claude', model: 'claude-haiku-5-5', tier: 'light', roles: ['coding']}],
    workspaceForCell: async () => workspace,
    persist: async () => {}, verifyModel: async () => true, inspectProvider: available,
    checks: async () => ({external: true, regression: true, build: true}),
    invoke: async input => {calls++; assert.equal(input.maxTurns, 5); assert.equal(input.writeFiles, true);
      return {success: true, answer: 'done', model: input.model.model, wallMs: 10, failure: null,
        usage: [{model: input.model.model, inputTokens: 10, outputTokens: 20, cacheReadTokens: 0,
          cacheWriteTokens: 0, cost: {min: .0001, max: .0001}, complete: true}]};},
  };
  assert.throws(() => createNativeCampaignPorts(options), /approval/);
  const ports = createNativeCampaignPorts({...options, nativeApproval: 'explicitly-approved'});
  const frozenPlan = freezeHandoff({schemaVersion: 1, goal: 'Fix ledger', immutableContracts: ['post(key)'],
    invariants: ['Stable key'], allowedFiles: ['src'], acceptanceTests: ['regression'], escalationConditions: ['API change'],
    limits: {turns: 5, wallMs: 5000, inputContextTokens: 85000}, contextPack: {id: 'pack-1', sha256: packHash}});
  const result = await ports.phase({phase: 'implement', model: 'h', taskId: 'F02', cellId: 'trial-1',
    frozenPlan,
    limits: {turns: 5, wallMs: 5000, inputContextTokens: 85000},
    signal: new AbortController().signal, onReceipt: async () => {}});
  assert.equal(calls, 1); assert.equal(result.record.granularity, 'phase');
  assert.equal(result.record.tokens.contextMax, null); assert.equal(result.record.cost.totalMaxUsd, .0001);
  assert.equal(result.record.checks.build, true);
  const denied = createNativeCampaignPorts({...options, nativeApproval: 'explicitly-approved', verifyModel: async () => false});
  await assert.rejects(denied.phase({phase: 'design', model: 'h', taskId: 'F02', cellId: 'trial-2',
    limits: {turns: 5, wallMs: 5000, inputContextTokens: 85000}, signal: new AbortController().signal, onReceipt: async () => {}}), /verified/);
  const exhausted = createNativeCampaignPorts({...options, nativeApproval: 'explicitly-approved',
    inspectProvider: async (...args) => ({...await available(...args), quota: 'limit-reached'})});
  await assert.rejects(exhausted.phase({phase: 'design', model: 'h', signal: new AbortController().signal}), /quota-exhausted/);
  assert.equal(calls, 1);
});
test('native hierarchical stories share accepted changes and recheck the combined result', async t => {
  const root = await mkdtemp(join(tmpdir(), 'vpr-integrated-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const frozenRoot = join(root, 'source'), isolatedRoot = join(root, 'isolated');
  await mkdir(frozenRoot);
  const contextPackPath = join(root, 'pack.json');
  const content = JSON.stringify({schemaVersion: 1, storyId: 'story_1', taskId: 'task_1',
    commit: 'fixture', createdAt: '2026-11-19T00:00:00Z', files: [], pending: [], totalBytes: 0});
  await writeFile(contextPackPath, content);
  const contextPack = {id: 'pack', sha256: createHash('sha256').update(content).digest('hex')};
  const limits = {turns: 5, wallMs: 5000, inputContextTokens: 85000};
  const handoff = {schemaVersion: 1, goal: 'Create files', immutableContracts: ['stable'], invariants: ['a then b'],
    allowedFiles: ['a.txt', 'b.txt'], acceptanceTests: ['regression'], escalationConditions: ['API change'], limits, contextPack};
  const stories = [{id: 'a', files: ['a.txt'], dependencies: []}, {id: 'b', files: ['b.txt'], dependencies: ['a']}];
  for (const outcome of ['accepted', 'integration-failure', 'first-story-rejected']) {
    const target = join(isolatedRoot, outcome), implemented = [], checked = [];
    const ports = createNativeCampaignPorts({nativeApproval: 'explicitly-approved', frozenRoot, isolatedRoot: target,
      receiptDirectory: join(target, 'receipts'), contextPackPath, contextPack, requirements: 'Implement two stories',
      features: fixture().features, models: [{id: 'h', model: 'haiku', provider: 'claude', roles: ['coding'], tier: 'light'}],
      allowedProviders: ['claude'], verifyModel: async () => true, inspectProvider: available, persist: async () => {},
      async checks(cwd, input) {
        checked.push(input.taskId);
        const hasB = await readFile(join(cwd, 'b.txt'), 'utf8').then(() => true, () => false);
        const regression = outcome !== 'first-story-rejected' && !(outcome === 'integration-failure' && hasB && input.taskId === 'task_a');
        return {external: true, regression, build: true};
      },
      async invoke(input) {
        let answer;
        if (input.phase === 'plan') answer = JSON.stringify({handoff, stories: outcome === 'first-story-rejected'
          ? stories.map(story => ({...story, dependencies: []})) : stories, escalate: false});
        else if (input.phase === 'review') answer = JSON.stringify({approved: true, findings: []});
        else {
          implemented.push(input.task);
          if (input.task === 'task_b') assert.equal(await readFile(join(input.cwd, 'a.txt'), 'utf8'), 'accepted output');
          await writeFile(join(input.cwd, input.task === 'task_a' ? 'a.txt' : 'b.txt'), 'accepted output');
          answer = 'done';
        }
        return {success: true, answer, model: 'haiku', wallMs: 10, failure: null, usage: [{model: 'haiku', inputTokens: 10,
          outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0, cost: {min: .001, max: .001}, complete: true}]};
      }});
    const trial = await runHierarchicalTrial({taskId: 'parent', triager: 'h', designer: 'h', advancedDesigner: 'h', reviewer: 'h', limits},
      {...ports, materializeTasks: async rows => rows.map(row => ({...row, taskId: 'task_' + row.id})),
        routeStory: async () => ({executorId: 'h', shadow: null})}, {nativeApproval: 'explicitly-approved'});
    assert.equal(trial.accepted, outcome === 'accepted');
    if (outcome === 'first-story-rejected') {
      assert.ok(implemented.every(task => task === 'task_a'));
      assert.equal(trial.runs[1].phases.length, 0);
      assert.deepEqual(trial.skippedStories, ['b']);
    } else {
      assert.deepEqual(implemented, ['task_a', 'task_b']);
      assert.deepEqual(checked, ['task_a', 'task_b', 'task_a', 'task_b']);
    }
  }
});
