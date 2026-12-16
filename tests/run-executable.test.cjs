const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {run} = require('../tools/run-executable.cjs');
(async () => {
  const credentials = {type:'authorized_user',client_id:'execution-client',client_secret:'synthetic-secret',refresh_token:'synthetic-refresh'};
  const config = {clientId:'execution-client',scopes:['https://www.googleapis.com/auth/spreadsheets','https://www.googleapis.com/auth/userinfo.email']};
  const input = {deploymentId:'test_deploy_123',function:'apiSaveSesi',parameters:[{reqId:'synthetic1',clientId:'6281234567890',payload:{}}]};
  const token = {access_token:'test-token',scope:config.scopes.join(' ')};
  const apiResult = {done:true,response:{result:{ok:true}}};
  function mock(refresh, info, api = {ok:true,data:apiResult}) {
    const calls = [];
    const request = async (url, options) => {
      calls.push({url,options});
      const value = url.endsWith('/token') ? refresh : url.endsWith('/tokeninfo') ? info : api;
      if (value instanceof Error) throw value;
      return {ok:value.ok,status:value.status,json:async () => value.data};
    };
    return {calls,request};
  }
  for (const number of [Infinity, -Infinity, NaN, JSON.parse('1e400')]) {
    const invalid = {...input, parameters:[{payload:{nested:[{number}]}}]};
    const m = mock({ok:true,data:token}, null);
    await assert.rejects(run(invalid, credentials, config, m.request), /PRECHECK_FAILED/);
    assert.equal(m.calls.length, 0);
  }
  const explicit = mock({ok:true,data:token}, null);
  assert.deepEqual(await run(input,credentials,config,explicit.request),{response:{ok:true}});
  assert.equal(explicit.calls.length,2);
  assert.equal(explicit.calls[1].url,'https://script.googleapis.com/v1/scripts/test_deploy_123:run');
  assert.deepEqual(JSON.parse(explicit.calls[1].options.body),{function:'apiSaveSesi',parameters:input.parameters,devMode:false});
  assert.equal(explicit.calls[0].options.redirect,'error'); assert.equal(explicit.calls[1].options.redirect,'error');
  const fallback = mock({ok:true,data:{access_token:'test-token'}},{ok:true,data:{scope:config.scopes.slice().reverse().join(' ')}});
  assert.deepEqual(await run(input,credentials,config,fallback.request),{response:{ok:true}});
  assert.equal(fallback.calls.length,3);
  assert.equal(fallback.calls[1].url,'https://oauth2.googleapis.com/tokeninfo');
  assert.equal(fallback.calls[1].options.method,'POST'); assert.equal(fallback.calls[1].options.redirect,'error');
  assert.equal(fallback.calls[1].options.headers.authorization,'Bearer test-token'); assert.equal(fallback.calls[1].options.body,undefined);
  for (const info of [
    {ok:true,data:{scope:config.scopes.join(' ')+' https://www.googleapis.com/auth/script.projects'}},
    {ok:false}, {ok:true,data:{}}, new Error('redirect synthetic-secret')
  ]) {
    const m = mock({ok:true,data:{access_token:'test-token'}},info);
    await assert.rejects(run(input,credentials,config,m.request),/SCOPE_CHECK_FAILED/); assert.equal(m.calls.length,2);
  }
  const excess = mock({ok:true,data:{access_token:'test-token',scope:config.scopes.join(' ')+' https://www.googleapis.com/auth/script.projects'}},null);
  await assert.rejects(run(input,credentials,config,excess.request),/SCOPE_CHECK_FAILED/); assert.equal(excess.calls.length,1);
  const refreshFailed = mock({ok:false},null);
  await assert.rejects(run(input,credentials,config,refreshFailed.request),/OAUTH_REFRESH_FAILED/); assert.equal(refreshFailed.calls.length,1);
  const empty = mock({ok:true,data:{access_token:'test-token',scope:''}},null);
  await assert.rejects(run(input,credentials,config,empty.request),/SCOPE_CHECK_FAILED/); assert.equal(empty.calls.length,1);
  const wrong = mock({ok:true,data:token},null);
  await assert.rejects(run(input,{...credentials,client_id:'management'},config,wrong.request),/PRECHECK_FAILED/); assert.equal(wrong.calls.length,0);
  await assert.rejects(run(input,credentials,{...config,scopes:[...config.scopes,'https://www.googleapis.com/auth/script.deployments']},wrong.request),/PRECHECK_FAILED/);
  for (const status of [401,403,500]) {
    const m = mock({ok:true,data:token},null,{ok:false,status});
    await assert.rejects(run(input,credentials,config,m.request),status === 401 ? /SCRIPT_HTTP_401/ : status === 403 ? /SCRIPT_HTTP_403/ : /SCRIPT_HTTP_ERROR/);
    assert.equal(m.calls.length,2);
  }
  const execution = mock({ok:true,data:token},null,{ok:true,data:{done:true,error:{message:'private'}}});
  assert.deepEqual(await run(input,credentials,config,execution.request),{error:{code:'SCRIPT_EXECUTION_ERROR'}});
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'coach-api-'));
  try {
    const auth = path.join(temp,'auth.json'), conf = path.join(temp,'config.json'), preload = path.join(temp,'fetch.cjs');
    fs.writeFileSync(auth,JSON.stringify({tokens:{silver:credentials}})); fs.writeFileSync(conf,JSON.stringify(config));
    fs.writeFileSync(preload, "global.fetch=async()=>{throw Error('unexpected network');};");
    const overflowInput = JSON.stringify(input).replace('"payload":{}', '"payload":{"nested":[1e400]}');
    const overflow = spawnSync(process.execPath,['--require',preload,'tools/run-executable.cjs',auth,'silver',conf],{input:overflowInput,encoding:'utf8'});
    assert.notEqual(overflow.status,0); assert.equal(overflow.stdout,''); assert.match(overflow.stderr,/PRECHECK_FAILED/);
    for (const stage of [0,1,2]) {
      fs.writeFileSync(preload,stage === 2 ? `let n=0; global.fetch=async()=>{if(n++===1) throw Error('redirect synthetic-secret'); return {ok:true,json:async()=>({access_token:'test-token'})};};` : `let n=0; global.fetch=async()=>{if(n++===${stage}) throw Error('redirect synthetic-secret'); return {ok:true,json:async()=>(${JSON.stringify(token)})};};`);
      const result = spawnSync(process.execPath,['--require',preload,'tools/run-executable.cjs',auth,'silver',conf],{input:JSON.stringify(input),encoding:'utf8'});
      assert.notEqual(result.status,0); assert.equal(result.stdout,''); assert.match(result.stderr,stage===0 ? /OAUTH_REFRESH_FAILED/ : stage===1 ? /SCRIPT_TRANSPORT_FAILED/ : /SCOPE_CHECK_FAILED/); assert.doesNotMatch(result.stderr,/synthetic-secret|redirect/);
    }
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
  console.log('PASS: scope refresh and tokeninfo fallback, stage errors and redirect rejection');
})().catch(() => { process.stderr.write('FAIL: executable client test\n'); process.exitCode = 1; });
