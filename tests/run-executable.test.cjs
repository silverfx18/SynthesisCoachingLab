const assert = require('node:assert/strict');
const {run} = require('../tools/run-executable.cjs');
(async () => {
  const credentials = {type:'authorized_user',client_id:'synthetic',client_secret:'synthetic',refresh_token:'synthetic'};
  const input = {deploymentId:'test_deploy_123',function:'apiSaveSesi',parameters:[{reqId:'synthetic1',clientId:'6281234567890',payload:{}}]};
  const calls = [];
  const request = async (url, options) => {
    calls.push({url, options});
    return {ok:true,json:async () => calls.length === 1 ? {access_token:'test-token'} : {done:true,response:{result:{ok:true}}}};
  };
  assert.deepEqual(await run(input, credentials, request), {response:{ok:true}});
  assert.equal(calls[1].url, 'https://script.googleapis.com/v1/scripts/test_deploy_123:run');
  assert.deepEqual(JSON.parse(calls[1].options.body), {function:'apiSaveSesi',parameters:input.parameters,devMode:false});
  assert.equal(calls[1].options.headers.authorization, 'Bearer test-token');
  assert.equal(calls[0].options.body.includes('grant_type=refresh_token'), true);
  await assert.rejects(run({...input,deploymentId:'invalid/path'}, credentials, request));
  await assert.rejects(run({...input,function:'saveSession'}, credentials, request));
  const executionError = async url => ({ok:true,json:async () => url.includes('oauth2') ? {access_token:'test-token'} : {done:true,error:{message:'private'}}});
  assert.deepEqual(await run(input, credentials, executionError), {error:{message:'Apps Script execution failed'}});
  const transportError = async () => ({ok:false});
  await assert.rejects(run(input, credentials, transportError), /OAuth refresh failed/);
  console.log('PASS: explicit deployment, non-dev request, profile refresh and error handling');
})().catch(() => { process.stderr.write('FAIL: executable client test\n'); process.exitCode = 1; });
