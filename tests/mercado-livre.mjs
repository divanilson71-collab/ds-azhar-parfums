import assert from 'node:assert/strict';

const env = {ML_APP_ID:'123456',ML_CLIENT_SECRET:'sample-test-secret-never-used-in-production',SUPABASE_ANON_KEY:'fake-anon',SUPABASE_SERVICE_ROLE_KEY:'fake-service'};
let handler;
globalThis.Deno={env:{get:n=>env[n]},serve:fn=>handler=fn};
const stateRows=new Map();let connection, tokenCalls=0;
const owner='00000000-0000-4000-8000-000000000001';
const f='https://qvndacyqxzsdvincwocj.supabase.co/functions/v1/mercado-livre';
const store='https://ds-azhar-parfums.onrender.com';
globalThis.fetch=async (input,options={})=>{
 const u=new URL(input),h=new Headers(options.headers),method=options.method||'GET';
 if(u.pathname==='/auth/v1/user')return h.get('authorization')==='Bearer admin-test'?Response.json({id:owner,app_metadata:{store_admin:true}}):Response.json({error:'unauthorized'},{status:401});
 if(u.pathname==='/rest/v1/ml_oauth_states'){
   if(method==='POST'){const row=JSON.parse(options.body);stateRows.set(row.state_hash,row);return new Response(null,{status:204});}
   if(method==='DELETE'&&u.searchParams.has('state_hash')){const k=u.searchParams.get('state_hash').slice(3),row=stateRows.get(k);stateRows.delete(k);return Response.json(row&&new Date(row.expires_at)>new Date()?[row]:[]);}
   return new Response(null,{status:204});
 }
 if(u.pathname==='/rest/v1/ml_connection'){
   if(method==='POST'){connection=JSON.parse(options.body);return new Response(null,{status:204});}
   if(!connection)return Response.json([]);
   const {sealed_tokens,owner_id,...metadata}=connection;return Response.json([metadata]);
 }
 if(u.pathname==='/oauth/token'){tokenCalls++;const params=options.body;assert.equal(params.get('client_id'),'123456');assert.equal(params.get('redirect_uri'),f+'/callback');assert.ok(params.get('code_verifier'));return Response.json({access_token:'token-test',refresh_token:'refresh-test',expires_in:21600,user_id:555,scope:'offline_access read'});}
 if(u.pathname==='/users/me'){assert.equal(h.get('authorization'),'Bearer token-test');return Response.json({id:555});}
 throw Error('unexpected '+u.pathname);
};
await import('../supabase/functions/mercado-livre/index.ts');
let response=await handler(new Request(f+'/status'));assert.equal(response.status,401);
response=await handler(new Request(f+'/start',{method:'POST',headers:{origin:'https://other.test',authorization:'Bearer admin-test'}}));assert.equal(response.status,403);
response=await handler(new Request(f+'/callback?code=fake&state=bad'));assert.equal(response.status,303);assert.ok(response.headers.get('location').includes('ml=invalid'));assert.equal(tokenCalls,0);
const headers={origin:store,authorization:'Bearer admin-test'};
delete env.ML_CLIENT_SECRET;
response=await handler(new Request(f+'/start',{method:'POST',headers}));assert.equal(response.status,409);
env.ML_CLIENT_SECRET='sample-test-secret-never-used-in-production';
response=await handler(new Request(f+'/start',{method:'POST',headers}));assert.equal(response.status,200);
const authUrl=new URL((await response.json()).authorization_url);
assert.equal(authUrl.origin,'https://auth.mercadolivre.com.br');assert.equal(authUrl.searchParams.get('redirect_uri'),f+'/callback');assert.equal(authUrl.searchParams.get('code_challenge_method'),'S256');
const state=authUrl.searchParams.get('state');assert.equal(state.length,43);
const callback=f+'/callback?code=test-code&state='+state;
response=await handler(new Request(callback));assert.equal(response.status,303);assert.ok(response.headers.get('location').includes('ml=connected'));assert.equal(tokenCalls,1);assert.ok(connection.sealed_tokens&&!connection.sealed_tokens.includes('token-test')&&!connection.sealed_tokens.includes('refresh-test'));
response=await handler(new Request(callback));assert.ok(response.headers.get('location').includes('ml=invalid'));assert.equal(tokenCalls,1);
response=await handler(new Request(f+'/status',{headers}));const status=await response.json();assert.equal(status.connection.seller_id,'555');assert.equal(status.connection.sealed_tokens,undefined);
console.log('PASS: admin access, CORS, missing secrets, OAuth state + PKCE, callback, replay denial, encrypted tokens, no token disclosure.');
