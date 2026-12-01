import test from 'node:test';
import assert from 'node:assert/strict';
import {register} from '../hooks/usage.js';

test('usage batches recover on restart and disabled capture starts no processes',async()=>{
  const store=new Map(),batches=[];
  let disabled,fail=false,calls=0;
  const host={store:{get:k=>store.get(k),set:(k,v)=>store.set(k,v),keys:()=>[...store.keys()],delete:k=>store.delete(k)},env:{get:key=>key==='VPR_CAPTURE_DISABLED'?disabled:undefined},command:{register(){}},ui:{log(){}},session:{id:()=> 'session'},plugin:{root:'.'},process:{run:(argv,{stdin})=>{
    calls++;
    if(argv.at(-1)==='record-batch'){
      if(fail)throw Error('disk unavailable');
      batches.push(JSON.parse(stdin));
    }
    return {exitCode:0,stdout:'{}'};
  }}};
  function start(){const hooks=new Map();register((name,...args)=>{hooks.set(name,args.at(-1));return {catch(){}}});return hooks;}
  let hooks=start();
  async function step(index){for await(const _ of hooks.get('turn.step')(host,{turnId:'turn',index},async function*(){return {usage:{model:'sonnet',input_tokens:2}};})){}}
  for(let i=0;i<8;i++)await step(i);
  assert.deepEqual(batches.map(b=>b.length),[8]);
  await step(8);
  fail=true;
  await hooks.get('session.end')(host,{},()=>{});
  assert.equal(store.size,1);
  hooks=start();
  fail=false;
  await hooks.get('session.start')(host,{},()=>{});
  assert.deepEqual(batches.map(b=>b.length),[8,1]);
  assert.equal(store.size,0);
  disabled='1';
  const before=calls;
  await hooks.get('session.start')(host,{},()=>{});
  await step(9);
  await hooks.get('session.end')(host,{},()=>{});
  assert.equal(store.size,0);
  assert.equal(calls,before);
});

test('recovery and identification failures cannot mix accounts across session starts', async () => {
  const hooks = new Map();
  register((name, ...args) => {
    hooks.set(name, args.at(-1));
    return {catch() {}};
  });
  const store = new Map();
  let account = 'first';
  const host = {
    plugin: {root: '.'}, env: {get() {}}, command: {register() {}}, ui: {log() {}},
    session: {id: () => 'session'},
    store: {keys: () => [...store.keys()], get: key => store.get(key), set: (key,row) => store.set(key,row)},
    process: {run(argv) {
      if (argv.at(-1) === 'identify' && account) return {exitCode: 0, stdout: JSON.stringify({accountKey: account})};
      throw Error('collector unavailable');
    }}
  };
  for (const [index, expected] of ['first', 'second', null].entries()) {
    account = expected;
    await hooks.get('session.start')(host, {}, () => {});
    const next = async function*() { return {usage: {model: 'sonnet', input_tokens: 1}}; };
    for await (const chunk of hooks.get('turn.step')(host, {turnId: 'turn', index}, next)) assert.fail(chunk);
    assert.equal(store.get('usage:session:turn:' + index + ':main').accountKey, expected);
  }
});
