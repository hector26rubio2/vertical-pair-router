import assert from 'node:assert/strict';
import test from 'node:test';
import {register} from '../hooks/guard-module.js';
import {haikuContextDecision} from '../hooks/haiku-context.js';
import {runMeasuredClaude} from '../tools/lib/run-measured-claude.mjs';

test('only a verified next request permits Haiku; historical/estimated counts cannot authorize it',()=>{
  for(const measurement of [undefined,{source:'last-response',tokens:10},{source:'local-estimate',tokens:10},{source:'exact-next-request',tokens:NaN}])
    assert.equal(haikuContextDecision('claude-haiku-5-5',measurement).action,'block');
  assert.equal(haikuContextDecision('haiku',{source:'exact-next-request',tokens:89999}).action,'continue');
  assert.equal(haikuContextDecision('haiku',{source:'exact-next-request',tokens:90000}).action,'compact');
  assert.equal(haikuContextDecision('haiku',{source:'exact-next-request',tokens:100000}).action,'compact');
  assert.equal(haikuContextDecision('haiku',{source:'exact-next-request',tokens:100001}).action,'block');
  assert.equal(haikuContextDecision('claude-sonnet-5-5').action,'continue');
});

for(const mode of ['off','warn','block']){
  for(const scenario of ['valid','auth','base','policy','bedrock','vertex','429','500','network','threshold']){
    test('Haiku '+mode+' / '+scenario+' applies to main and worker',async()=>{
      const handlers=new Map(),logs=[];
      register((name,handler)=>{handlers.set(name,handler);return {catch(){}};});
      let counts=0;
      const api={fs:{read:async()=>JSON.stringify({haikuGuard:{enabled:mode!=='off',mode}})},env:{get:async key=>({ANTHROPIC_BASE_URL:scenario==='base'?'https://other.example':undefined,CLAUDE_CODE_USE_BEDROCK:scenario==='bedrock'?'1':undefined,CLAUDE_CODE_USE_VERTEX:scenario==='vertex'?'1':undefined})[key]},
        ui:{log:msg=>logs.push(msg)},settings:{read:async()=>scenario==='policy'?{managed:true}:{}},
        session:{authorize:async()=>({kind:scenario==='auth'?'other':'bearer'}),messages:async()=>[]},
        http:{fetch:async()=>{counts++;if(scenario==='network')throw Error();return {ok:!['429','500'].includes(scenario),status:Number(scenario),text:JSON.stringify({input_tokens:scenario==='threshold'?90000:10})};}}};
      await handlers.get('session.start')(api,{},()=>{});
      for(const agentId of [undefined,'worker']){
        let sent=false;
        const next=Object.assign(async()=>{sent=true;return {};},{origin:{plugin:'engine'}});
        const event={url:'https://api.anthropic.com/v1/messages',init:{body:JSON.stringify({model:'haiku',messages:[]})}};
        for await(const _ of handlers.get('turn.step')(api,{model:'haiku',agentId},async function*(){return await handlers.get('http.fetch')(api,event,next);})){}
        assert.equal(sent,mode!=='block'||scenario==='valid');
      }
      assert.equal(counts,mode==='off'||['auth','base','policy','bedrock','vertex'].includes(scenario)?0:2);
      assert.equal(logs.length>0,mode!=='off'&&scenario!=='valid');
    });
  }
}
test('measured launcher refuses Haiku before starting any provider process',async()=>{
  const result=await runMeasuredClaude({executable:'this-executable-must-never-start',cwd:process.cwd(),args:['--model','haiku'],prompt:'no execution'});
  assert.equal(result.stopped,'context-guard-unverified');assert.equal(result.stdoutBytes,0);
  assert.equal(result.completeAccounting,false);assert.equal(result.models.length,0);
});
