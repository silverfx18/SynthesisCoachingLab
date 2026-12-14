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
  const calls = [];
  const token = {access_token:'test-token',scope:config.scopes.join(' ')};
  const request = async (url, options) => {
    calls.push({url, options});
    return {ok:true,json:async () => calls.length === 1 ? token : {done:true,response:{result:{ok:true}}}};
  };
  assert.deepEqual(await run(input, credentials, config, request), {response:{ok:true}});
  assert.equal(calls[1].url, 'https://script.googleapis.com/v1/scripts/test_deploy_123:run');
  assert.deepEqual(JSON.parse(calls[1].options.body), {function:'apiSaveSesi',parameters:input.parameters,devMode:false});
  assert.equal(calls[1].options.headers.authorization, 'Bearer test-token');
  assert.equal(calls[0].options.body.includes('grant_type=refresh_token'), true);
  assert.equal(calls[0].options.redirect, 'error'); assert.equal(calls[1].options.redirect, 'error');
  await assert.rejects(run({...input,deploymentId:'invalid/path'}, credentials, config, request));
  await assert.rejects(run({...input,function:'saveSession'}, credentials, config, request));
  let count = 0;
  await assert.rejects(run(input, {...credentials,client_id:'management-client'}, config, async () => { count++; }));
  assert.equal(count, 0);
  const scopeRequest = scope => async () => { count++; return {ok:true,json:async () => ({access_token:'test-token',scope})}; };
  count = 0; await assert.rejects(run(input, credentials, config, scopeRequest(config.scopes.join(' ')+' https://www.googleapis.com/auth/script.projects'))); assert.equal(count, 1);
  count = 0; await assert.rejects(run(input, credentials, config, scopeRequest(undefined))); assert.equal(count, 1);
  await assert.rejects(run(input, credentials, {...config,scopes:[...config.scopes,'https://www.googleapis.com/auth/script.deployments']}, request));
  const executionError = async url => ({ok:true,json:async () => url.includes('oauth2') ? token : {done:true,error:{message:'private'}}});
  assert.deepEqual(await run(input, credentials, config, executionError), {error:{message:'Apps Script execution failed'}});
  for (const redirectStage of [0,1]) {
    let calls = 0;
    const redirect = async (_, options) => { assert.equal(options.redirect,'error'); if (calls++ === redirectStage) throw Error('redirect synthetic-secret'); return {ok:true,json:async () => token}; };
    await assert.rejects(run(input, credentials, config, redirect));
  }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'coach-api-'));
  try {
    const authPath = path.join(temp,'auth.json'), configPath = path.join(temp,'config.json'), preload = path.join(temp,'fetch.cjs');
    fs.writeFileSync(authPath, JSON.stringify({tokens:{silver:credentials}})); fs.writeFileSync(configPath, JSON.stringify(config));
    for (const stage of [0,1]) {
      fs.writeFileSync(preload, `let n=0; global.fetch=async()=>{if(n++===${stage}) throw Error('redirect synthetic-secret'); return {ok:true,json:async()=>(${JSON.stringify(token)})};};`);
      const result = spawnSync(process.execPath,['--require',preload,'tools/run-executable.cjs',authPath,'silver',configPath],{input:JSON.stringify(input),encoding:'utf8'});
      assert.notEqual(result.status, 0); assert.equal(result.stdout, ''); assert.match(result.stderr,/Execution failed/); assert.doesNotMatch(result.stderr,/synthetic-secret|redirect/);
    }
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
  console.log('PASS: deployment, redirect rejection, profile binding and effective scopes');
})().catch(() => { process.stderr.write('FAIL: executable client test\n'); process.exitCode = 1; });
