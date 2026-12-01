import assert from 'node:assert/strict';
import test from 'node:test';
import {register} from '../hooks/guard-module.js';

test('merged settings preserve user values and announce defaults once at startup',async()=>{
  for(const mode of ['0','warn']){
    const hooks=new Map(),logs=[];
    register((name,fn)=>{hooks.set(name,fn);return {catch(){}};});
    let inherited;
    const api={fs:{read:async()=>JSON.stringify({haikuGuard:{autoCompactWindow:500,compactAt:400}})},env:{get:async key=>key==='VPR_HAIKU_GUARD'?mode:key==='CLAUDE_AUTOCOMPACT_PCT_OVERRIDE'?inherited:undefined},settings:{read:async()=>({})},session:{authorize:async()=>({kind:'bearer'}),model:async()=>'custom-haiku-v20'},ui:{log:msg=>logs.push(msg)}};
    const read=settings=>hooks.get('settings.read')(api,{layers:[]},Object.assign(async()=>settings,{origin:{plugin:'engine'}}));
    const custom={modelSettings:{'custom-haiku-v20':{autoCompactWindow:456}},env:{CLAUDE_AUTOCOMPACT_PCT_OVERRIDE:'97'}};
    assert.deepEqual(await read(custom),custom);
    inherited='94';
    assert.equal((await read({})).env,undefined);
    inherited=undefined;
    const defaults=await read({});
    assert.deepEqual(defaults,mode==='0'?{}:{modelSettings:{'custom-haiku-v20':{autoCompactWindow:500}},env:{CLAUDE_AUTOCOMPACT_PCT_OVERRIDE:'80'}});
    assert.equal(logs.length,0);
    await hooks.get('session.start')(api,{},()=>{});
    await read({});
    assert.equal(logs.length,mode==='0'?0:1);
  }
});
