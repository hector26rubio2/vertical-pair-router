import {createContextGuard} from './guard-module.js';

async function bridge(run,root,action,input){
  const result=await run(['node',root+'/hooks/scripts/usage-bridge.mjs',action],{stdin:JSON.stringify(input),timeoutMs:5000});
  if(result.exitCode!==0)throw Error('Local usage collector unavailable');return JSON.parse(result.stdout);
}
const BATCH_SIZE=8;
async function flushUsage(host){
  const keys=(await host.keys()).filter(key=>key.startsWith('usage:'));
  for(let offset=0;offset<keys.length;offset+=BATCH_SIZE){
    const batch=keys.slice(offset,offset+BATCH_SIZE);
    const rows=(await Promise.all(batch.map(key=>host.get(key)))).filter(Boolean);
    if(rows.length)await host.record(rows);
    // A failed or interrupted batch remains durable. Ledger IDs deduplicate replay.
    for(const key of batch)await host.remove(key);
  }
}

async function runWorkflow(run,spawn,root,cwd,sessionId,argument){
  const preview=/^--preview(?:\s|$)/u.test(argument);
  let file=preview?argument.replace(/^--preview\s*/u,''):argument;
  if(file.length>=2&&['"',"'"].includes(file[0])&&file.at(-1)===file[0])file=file.slice(1,-1);
  if(!file||file.includes('\0'))throw Error('A task file is required');
  const candidates=[root+'/bin/vpr.mjs',root+'/../bin/vpr.mjs',root+'/packages/cli/dist/bin.js'];
  const probe=await run(['node','--input-type=module','-e','import {access} from "node:fs/promises"; for(const file of process.argv.slice(1))try{await access(file);console.log(file);process.exit(0);}catch{} process.exit(2);',...candidates],{timeoutMs:5000});
  if(probe.exitCode!==0)throw Error('VPR executable missing from plugin installation');
  // Native process.run is capped at ten minutes. The owned stream keeps
  // cancellation attached to the command while the CLI enforces its own deadline.
  const stream=spawn({argv:['node',probe.stdout.trim(),'agent','run','--project',cwd,'--input',file,...(preview?['--preview']:[])],env:{VPR_PARENT_SESSION:sessionId}});
  let stdout='',finished=false;
  try{
    for(;;){const part=await stream.next();if(part.done){finished=true;return {stdout,exitCode:part.value.code??1};}if(part.value.stream==='stdout'){stdout+=part.value.text;if(stdout.length>1048576)throw Error('Workflow output exceeded the bounded receipt size');}}
  }finally{if(!finished)await stream.return();}
}
export function register(on){
  const guard=createContextGuard();
  on('http.fetch',async($,e,next)=>guard.request({ui:{log:text=>$.ui.log(text)},session:{authorize:()=>$.session.authorize()},http:{fetch:(url,init)=>$.http.fetch(url,init)}},e,next)).catch(($,e,next)=>next(e));
  on('settings.read',async($,e,next)=>guard.settings(e,next,{readProfile:()=>$.fs.read('.vpr/profile.json'),override:()=>$.env.get('VPR_HAIKU_GUARD'),model:()=>$.session.model(),percent:()=>$.env.get('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE'),log:text=>$.ui.log(text)}));
  let account=null;
  let pending=0;
  on('session.start',async($,e,next)=>{
    try{await guard.initialize({readProfile:()=>$.fs.read('.vpr/profile.json'),override:()=>$.env.get('VPR_HAIKU_GUARD'),policy:()=>$.settings.read({source:'policy'}),auth:()=>$.session.authorize(),base:()=>$.env.get('ANTHROPIC_BASE_URL'),bedrock:()=>$.env.get('CLAUDE_CODE_USE_BEDROCK'),vertex:()=>$.env.get('CLAUDE_CODE_USE_VERTEX'),log:text=>$.ui.log(text)});}catch{}
    if(await $.env.get('VPR_CAPTURE_DISABLED')!=='1')try{await flushUsage({keys:()=>$.store.keys(),get:key=>$.store.get(key),remove:key=>$.store.delete(key),record:rows=>bridge((argv,opts)=>$.process.run(argv,opts),$.plugin.root,'record-batch',rows)});account=(await bridge((argv,options)=>$.process.run(argv,options),$.plugin.root,'identify',{})).accountKey;}catch{}
    await $.command.register({name:'vpr-use',description:'Consumo por sesión, cuenta, proveedor y modelo; sin inferencia',argumentHint:'[all|account]',immediate:true});
    await $.command.register({name:'vpr-run',description:'Ejecuta una tarea JSON con proveedores autorizados y registra su consumo',argumentHint:'[--preview] <tarea.json>',immediate:true});
    return next(e);
  });
  on('turn.step',async function*($,e,next){
    const started=Date.now();
    const messages=guard.needsHistory(e.model)?await $.session.messages({as:'api',...(e.agentId?{agentId:e.agentId}:{})}):null;
    const result=yield* guard.step(e,next,messages);
    if(result?.usage && await $.env.get('VPR_CAPTURE_DISABLED')!=='1'){
      try{
        const u=result.usage;
        const sessionId=await $.session.id();
        const agent=e.agentId??'main';
        const id=e.turnId+':'+e.index+':'+agent;
        const usage={input_tokens:u.input_tokens,output_tokens:u.output_tokens,cache_read_input_tokens:u.cache_read_input_tokens,cache_creation_input_tokens:u.cache_creation_input_tokens};
        await $.store.set('usage:'+sessionId+':'+id,{provider:'claude',sessionId,accountKey:account,id,model:u.model,agent,role:e.agentId?'subagent':'main',wallMs:Math.max(0,Date.now()-started),usage});
        if(++pending>=BATCH_SIZE){
          pending=0;
          await flushUsage({keys:()=>$.store.keys(),get:key=>$.store.get(key),remove:key=>$.store.delete(key),record:rows=>bridge((argv,opts)=>$.process.run(argv,opts),$.plugin.root,'record-batch',rows)});
        }
      }catch{$.ui.log('VPR: no se pudo guardar la medición local.');}
    }
    return result;
  }).catch(async function*($,e,next){return yield* guard.fallback(e,next);});
  on('session.end',async($,e,next)=>{
    if(await $.env.get('VPR_CAPTURE_DISABLED')!=='1')try{await flushUsage({keys:()=>$.store.keys(),get:key=>$.store.get(key),remove:key=>$.store.delete(key),record:rows=>bridge((argv,opts)=>$.process.run(argv,opts),$.plugin.root,'record-batch',rows)});}catch{$.ui.log('VPR: lote pendiente para la próxima sesión.');}
    return next(e);
  });
  on('session.measure',async($,e,next)=>{
    if(account && await $.env.get('VPR_CAPTURE_DISABLED')!=='1')try{await bridge((argv,options)=>$.process.run(argv,options),$.plugin.root,'observe',{provider:'claude',accountKey:account,context:e.context,windows:e.rateLimits});}catch{}
    return next(e);
  });
  on('command.run',{command:'vpr-use'},async($,e)=>{
    const live=await $.session.usage();
    const parts=e.args.trim().split(/\s+/u),scope=parts.includes('all')?'machine':parts.includes('account')?'account':'session';
    let report={text:'VPR: captura local desactivada.'};if(await $.env.get('VPR_CAPTURE_DISABLED')!=='1')try{await flushUsage({keys:()=>$.store.keys(),get:key=>$.store.get(key),remove:key=>$.store.delete(key),record:rows=>bridge((argv,opts)=>$.process.run(argv,opts),$.plugin.root,'record-batch',rows)});report=await bridge((argv,options)=>$.process.run(argv,options),$.plugin.root,'report',{scope,sessionId:await $.session.id(),account,detail:parts.includes('detail')});}catch{report={text:'VPR: registro local no disponible; consumo desconocido.'};}
    const limits=live.rateLimits.map(w=>w.kind+': '+Math.max(0,100-w.percentUsed)+'% restante'+(w.resetsAt?' · reinicia '+w.resetsAt:'')).join('\n')||'Cuota de cuenta: no disponible';
    const text=report.text+'\nModelo actual: '+await $.session.model()+'\nContexto actual: '+(live.context.tokens??'N/D')+' / '+live.context.window+' tokens\n'+limits+'\nCosto estimado del host Claude: '+(live.cost?.usd??'N/D')+' USD. No se suma otra vez al desglose.';
    // ui.log is display-only in the native contract. Command text would enter
    // later model prompts even with an empty context array.
    for(let at=0;at<text.length;at+=1800)$.ui.log(text.slice(at,at+1800));
    return {context:[],exitCode:0};
  });
  on('command.run',{command:'vpr-run'},async($,e)=>{
    if(!e.args.trim()){$.ui.log('Uso: /vpr-run ruta/tarea.json');return {context:[],exitCode:2};}
    const result=await runWorkflow((argv,options)=>$.process.run(argv,options),request=>$.process.spawn(request),$.plugin.root,await $.session.cwd(),await $.session.id(),e.args.trim());
    try{const receipt=JSON.parse(result.stdout);$.ui.log('VPR: '+(receipt.state??receipt.decision?.status??'desconocido')+' · '+(receipt.receipt??'sin ejecución')+'\nUsa /vpr-use para el desglose de consumo.');if(typeof receipt.reviewSummary==='string')for(let at=0;at<receipt.reviewSummary.length;at+=1800)$.ui.log(receipt.reviewSummary.slice(at,at+1800));}
    catch{$.ui.log('VPR no completó la ejecución. Comprueba el perfil, el archivo de tarea y los permisos del host.');}
    return {context:[],exitCode:result.exitCode??1};
  });
}
