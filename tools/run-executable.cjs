'use strict';
const fs = require('node:fs');
const allowed = new Set(['apiVersion', 'apiGetTracker', 'apiSaveTracker', 'apiSaveAntropometri', 'apiSaveReport', 'apiSaveSesi']);

async function run(input, credentials, request = fetch) {
  if (!input || typeof input !== 'object' || !/^[A-Za-z0-9_-]{10,200}$/.test(input.deploymentId || '') || !allowed.has(input.function) || !Array.isArray(input.parameters)) throw Error('Invalid request');
  if (input.function === 'apiVersion' ? input.parameters.length !== 0 : input.parameters.length !== 1 || !input.parameters[0] || typeof input.parameters[0] !== 'object' || Array.isArray(input.parameters[0])) throw Error('Invalid parameters');
  if (!credentials || credentials.type !== 'authorized_user' || !credentials.client_id || !credentials.client_secret || !credentials.refresh_token) throw Error('Invalid run profile');
  const refresh = await request('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: {'content-type':'application/x-www-form-urlencoded'},
    body: new URLSearchParams({client_id:credentials.client_id, client_secret:credentials.client_secret, refresh_token:credentials.refresh_token, grant_type:'refresh_token'}).toString()
  });
  if (!refresh.ok) throw Error('OAuth refresh failed');
  const token = await refresh.json();
  if (typeof token.access_token !== 'string' || !token.access_token) throw Error('OAuth refresh returned no token');
  const response = await request('https://script.googleapis.com/v1/scripts/' + encodeURIComponent(input.deploymentId) + ':run', {
    method:'POST', headers:{authorization:'Bearer ' + token.access_token, 'content-type':'application/json'},
    body: JSON.stringify({function:input.function, parameters:input.parameters, devMode:false})
  });
  if (!response.ok) throw Error('Apps Script API request failed');
  const data = await response.json();
  if (data.error) return {error:{message:'Apps Script execution failed'}};
  if (!data.done || !data.response || !Object.hasOwn(data.response, 'result')) throw Error('Apps Script returned no result');
  return {response:data.response.result};
}
async function main() {
  const [authPath, user, ...extra] = process.argv.slice(2);
  if (!authPath || !user || extra.length) throw Error('Usage: node tools/run-executable.cjs AUTH_FILE USER');
  const auth = JSON.parse(fs.readFileSync(authPath, 'utf8'));
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const result = await run(input, auth.tokens && auth.tokens[user]);
  process.stdout.write(JSON.stringify(result) + '\n');
  if (result.error) process.exitCode = 1;
}
if (require.main === module) main().catch(() => { process.stderr.write('Execution failed; check target and credentials privately.\n'); process.exitCode = 1; });
module.exports = {run};
