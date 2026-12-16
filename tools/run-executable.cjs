'use strict';
const fs = require('node:fs');
const allowed = new Set(['apiVersion', 'apiGetTracker', 'apiSaveTracker', 'apiSaveAntropometri', 'apiSaveReport', 'apiSaveSesi']);

class StageError extends Error {
  constructor(code) { super(code); this.code = code; }
}
function hasNonFiniteNumber(value) {
  if (typeof value === 'number') return !Number.isFinite(value);
  if (value && typeof value === 'object') return Object.values(value).some(hasNonFiniteNumber);
  return false;
}
function validateConfig(config) {
  const forbidden = /\/auth\/(?:script\.(?:projects|deployments|webapp\.deploy)|cloud-platform|service\.management|logging(?:\.|$)|drive(?:\.|$))/;
  if (!config || typeof config.clientId !== 'string' || !config.clientId || !Array.isArray(config.scopes) || !config.scopes.length || config.scopes.some(s => typeof s !== 'string' || !s || /\s/.test(s) || forbidden.test(s)) || new Set(config.scopes).size !== config.scopes.length) throw new StageError('PRECHECK_FAILED');
}
async function run(input, credentials, config, request = fetch) {
  if (!input || typeof input !== 'object' || !/^[A-Za-z0-9_-]{10,200}$/.test(input.deploymentId || '') || !allowed.has(input.function) || !Array.isArray(input.parameters)) throw new StageError('PRECHECK_FAILED');
  if (input.function === 'apiVersion' ? input.parameters.length !== 0 : input.parameters.length !== 1 || !input.parameters[0] || typeof input.parameters[0] !== 'object' || Array.isArray(input.parameters[0])) throw new StageError('PRECHECK_FAILED');
  if (hasNonFiniteNumber(input.parameters)) throw new StageError('PRECHECK_FAILED');
  if (!credentials || credentials.type !== 'authorized_user' || !credentials.client_id || !credentials.client_secret || !credentials.refresh_token) throw new StageError('PRECHECK_FAILED');
  validateConfig(config);
  if (credentials.client_id !== config.clientId) throw new StageError('PRECHECK_FAILED');
  let token;
  try {
    const refresh = await request('https://oauth2.googleapis.com/token', {
      method: 'POST', redirect: 'error', headers: {'content-type':'application/x-www-form-urlencoded'},
      body: new URLSearchParams({client_id:credentials.client_id, client_secret:credentials.client_secret, refresh_token:credentials.refresh_token, grant_type:'refresh_token'}).toString()
    });
    if (!refresh.ok) throw Error();
    token = await refresh.json();
    if (typeof token.access_token !== 'string' || !token.access_token) throw Error();
  } catch (_) { throw new StageError('OAUTH_REFRESH_FAILED'); }
  let scope = token.scope;
  if (scope === undefined) {
    try {
      const info = await request('https://oauth2.googleapis.com/tokeninfo', {
        method:'POST', redirect:'error', headers:{authorization:'Bearer ' + token.access_token, 'content-type':'application/x-www-form-urlencoded;charset=UTF-8'}
      });
      if (!info.ok) throw Error();
      scope = (await info.json()).scope;
    } catch (_) { throw new StageError('SCOPE_CHECK_FAILED'); }
  }
  if (typeof scope !== 'string' || !scope.trim()) throw new StageError('SCOPE_CHECK_FAILED');
  const effective = scope.trim().split(/\s+/);
  if (new Set(effective).size !== config.scopes.length || effective.some(s => !config.scopes.includes(s))) throw new StageError('SCOPE_CHECK_FAILED');
  let response;
  try {
    response = await request('https://script.googleapis.com/v1/scripts/' + encodeURIComponent(input.deploymentId) + ':run', {
      method:'POST', redirect:'error', headers:{authorization:'Bearer ' + token.access_token, 'content-type':'application/json'},
      body: JSON.stringify({function:input.function, parameters:input.parameters, devMode:false})
    });
  } catch (_) { throw new StageError('SCRIPT_TRANSPORT_FAILED'); }
  if (!response.ok) throw new StageError(response.status === 401 ? 'SCRIPT_HTTP_401' : response.status === 403 ? 'SCRIPT_HTTP_403' : 'SCRIPT_HTTP_ERROR');
  let data;
  try { data = await response.json(); } catch (_) { throw new StageError('SCRIPT_RESPONSE_INVALID'); }
  if (!data || typeof data !== 'object') throw new StageError('SCRIPT_RESPONSE_INVALID');
  if (data.error) return {error:{code:'SCRIPT_EXECUTION_ERROR'}};
  if (!data.done || !data.response || !Object.hasOwn(data.response, 'result')) throw new StageError('SCRIPT_RESPONSE_INVALID');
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
if (require.main === module) main().catch(err => { const code = err instanceof StageError ? err.code : 'PRECHECK_FAILED'; process.stderr.write(code + '\n'); process.exitCode = 1; });
module.exports = {run};
