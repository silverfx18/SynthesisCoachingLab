'use strict';
const fs = require('node:fs');
const allowed = new Set(['apiVersion', 'apiGetTracker', 'apiSaveTracker', 'apiSaveAntropometri', 'apiSaveReport', 'apiSaveSesi']);

function validateConfig(config) {
  const forbidden = /\/auth\/(?:script\.(?:projects|deployments|webapp\.deploy)|cloud-platform|service\.management|logging(?:\.|$)|drive(?:\.|$))/;
  if (!config || typeof config.clientId !== 'string' || !config.clientId || !Array.isArray(config.scopes) || !config.scopes.length || config.scopes.some(s => typeof s !== 'string' || !s || /\s/.test(s) || forbidden.test(s)) || new Set(config.scopes).size !== config.scopes.length) throw Error('Invalid execution configuration');
}
async function run(input, credentials, config, request = fetch) {
  if (!input || typeof input !== 'object' || !/^[A-Za-z0-9_-]{10,200}$/.test(input.deploymentId || '') || !allowed.has(input.function) || !Array.isArray(input.parameters)) throw Error('Invalid request');
  if (input.function === 'apiVersion' ? input.parameters.length !== 0 : input.parameters.length !== 1 || !input.parameters[0] || typeof input.parameters[0] !== 'object' || Array.isArray(input.parameters[0])) throw Error('Invalid parameters');
  if (!credentials || credentials.type !== 'authorized_user' || !credentials.client_id || !credentials.client_secret || !credentials.refresh_token) throw Error('Invalid run profile');
  validateConfig(config);
  if (credentials.client_id !== config.clientId) throw Error('Run client mismatch');
  const refresh = await request('https://oauth2.googleapis.com/token', {
    method: 'POST', redirect: 'error', headers: {'content-type':'application/x-www-form-urlencoded'},
    body: new URLSearchParams({client_id:credentials.client_id, client_secret:credentials.client_secret, refresh_token:credentials.refresh_token, grant_type:'refresh_token'}).toString()
  });
  if (!refresh.ok) throw Error('OAuth refresh failed');
  const token = await refresh.json();
  if (typeof token.access_token !== 'string' || !token.access_token) throw Error('OAuth refresh returned no token');
  if (typeof token.scope !== 'string' || !token.scope.trim()) throw Error('OAuth scope unavailable');
  const effective = token.scope.trim().split(/\s+/);
  if (new Set(effective).size !== config.scopes.length || effective.some(s => !config.scopes.includes(s))) throw Error('OAuth scope mismatch');
  const response = await request('https://script.googleapis.com/v1/scripts/' + encodeURIComponent(input.deploymentId) + ':run', {
    method:'POST', redirect:'error', headers:{authorization:'Bearer ' + token.access_token, 'content-type':'application/json'},
    body: JSON.stringify({function:input.function, parameters:input.parameters, devMode:false})
  });
  if (!response.ok) throw Error('Apps Script API request failed');
  const data = await response.json();
  if (data.error) return {error:{message:'Apps Script execution failed'}};
  if (!data.done || !data.response || !Object.hasOwn(data.response, 'result')) throw Error('Apps Script returned no result');
  return {response:data.response.result};
}
async function main() {
  const [authPath, user, configPath, ...extra] = process.argv.slice(2);
  if (!authPath || !user || !configPath || extra.length) throw Error('Invalid arguments');
  const auth = JSON.parse(fs.readFileSync(authPath, 'utf8'));
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const result = await run(input, auth.tokens && auth.tokens[user], config);
  process.stdout.write(JSON.stringify(result) + '\n');
  if (result.error) process.exitCode = 1;
}
if (require.main === module) main().catch(() => { process.stderr.write('Execution failed; check target and credentials privately.\n'); process.exitCode = 1; });
module.exports = {run};
