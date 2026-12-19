// AZHAR / Mercado Livre OAuth. All secrets remain server-side.
const STORE = "https://ds-azhar-parfums.onrender.com";
const PROJECT = "https://qvndacyqxzsdvincwocj.supabase.co";
const REDIRECT = PROJECT + "/functions/v1/mercado-livre/callback";
const ALLOW = {"Access-Control-Allow-Origin":STORE,"Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Vary":"Origin"};
const noCache = {"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const json = (body, status=200) => Response.json(body,{status,headers:{...ALLOW,...noCache}});
const safeRedirect = (result) => new Response(null,{status:303,headers:{...noCache,Location:STORE+"/?ml="+result+"#admin"}});
const enc = new TextEncoder();
const url64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const random = () => url64(crypto.getRandomValues(new Uint8Array(32)));
const hash = async (value) => url64(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(value))));
function key(name,legacy){
  const keys=Deno.env.get(name);
  if(keys){ const parsed=JSON.parse(keys); if(parsed.default)return parsed.default; }
  const fallback=Deno.env.get(legacy);
  if(!fallback)throw Error("configuration");
  return fallback;
}
function settings(){
  return {id:Deno.env.get("ML_APP_ID")||"",secret:Deno.env.get("ML_CLIENT_SECRET")||"",pkce:Deno.env.get("ML_PKCE_ENABLED")!=="false"};
}
function configured(s){return /^\d+$/.test(s.id)&&s.secret.length>=16;}
function serverHeaders(){
  const k=key("SUPABASE_SECRET_KEYS","SUPABASE_SERVICE_ROLE_KEY");
  return {apikey:k,...(k.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+k})};
}
async function db(path,options={}){
  const r=await fetch(PROJECT+"/rest/v1/"+path,{...options,headers:{...serverHeaders(),"Content-Type":"application/json",...(options.headers||{})},redirect:"error"});
  if(!r.ok)throw Error("storage");
  // PostgREST return=minimal can produce 201 Created with an empty body.
  const content=await r.text();
  return content.trim()?JSON.parse(content):null;
}
async function admin(req){
  const bearer=req.headers.get("authorization")||"";
  if(!/^Bearer [^\s]+$/.test(bearer))return null;
  const r=await fetch(PROJECT+"/auth/v1/user",{headers:{apikey:key("SUPABASE_PUBLISHABLE_KEYS","SUPABASE_ANON_KEY"),Authorization:bearer},redirect:"error"});
  if(!r.ok)return null;
  const user=await r.json();
  return user.app_metadata?.store_admin===true&&user.id?user:null;
}
async function encrypt(payload,secret,owner){
  // The client secret is high entropy and remains in the secrets manager.
  // Tokens encrypted under an old secret must be re-authorized after rotation.
  const digest=await crypto.subtle.digest("SHA-256",enc.encode("azhar-ml-tokens-v1:"+secret));
  const key=await crypto.subtle.importKey("raw",digest,"AES-GCM",false,["encrypt"]);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:enc.encode(owner)},key,enc.encode(JSON.stringify(payload)));
  return url64(iv)+"."+url64(new Uint8Array(cipher));
}
async function callback(url){
  const state=url.searchParams.get("state"),code=url.searchParams.get("code");
  if(!state||!(/^[\w-]{43}$/.test(state)))return safeRedirect("invalid");
  // Consume the state atomically. An expired or reused state cannot redeem a code.
  const states=await db("ml_oauth_states?state_hash=eq."+await hash(state)+"&expires_at=gt."+encodeURIComponent(new Date().toISOString()),{method:"DELETE",headers:{Prefer:"return=representation"}});
  if(!Array.isArray(states)||states.length!==1)return safeRedirect("invalid");
  if(!code||code.length>2048||url.searchParams.has("error"))return safeRedirect("denied");
  const pending=states[0],s=settings();
  if(!configured(s))return safeRedirect("configuration");
  const body=new URLSearchParams({grant_type:"authorization_code",client_id:s.id,client_secret:s.secret,code,redirect_uri:REDIRECT});
  if(pending.code_verifier)body.set("code_verifier",pending.code_verifier);
  const tokenRes=await fetch("https://api.mercadolibre.com/oauth/token",{method:"POST",headers:{Accept:"application/json","Content-Type":"application/x-www-form-urlencoded"},body,redirect:"error"});
  if(!tokenRes.ok)return safeRedirect("authorization");
  const token=await tokenRes.json();
  if(typeof token.access_token!=="string"||typeof token.refresh_token!=="string"||!Number.isFinite(token.expires_in)||token.expires_in<=0)return safeRedirect("authorization");
  const meRes=await fetch("https://api.mercadolibre.com/users/me",{headers:{Authorization:"Bearer "+token.access_token},redirect:"error"});
  if(!meRes.ok)return safeRedirect("account");
  const me=await meRes.json(),seller=String(me.id||"");
  if(!/^\d+$/.test(seller)||seller!==String(token.user_id))return safeRedirect("account");
  const prior=await db("ml_connection?owner_id=eq."+encodeURIComponent(pending.owner_id)+"&select=seller_id");
  if(prior.length&&prior[0].seller_id!==seller)return safeRedirect("different-account");
  const sealed=await encrypt({access_token:token.access_token,refresh_token:token.refresh_token},s.secret,pending.owner_id);
  const expires_at=new Date(Date.now()+token.expires_in*1000).toISOString();
  await db("ml_connection?on_conflict=owner_id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({owner_id:pending.owner_id,seller_id:seller,sealed_tokens:sealed,expires_at,scope:String(token.scope||""),verified_at:new Date().toISOString()})});
  return safeRedirect("connected");
}
Deno.serve(async req=>{
  const url=new URL(req.url),path=url.pathname.replace(/\/$/,"").split("/").pop();
  try{
    if(req.method==="OPTIONS")return req.headers.get("origin")===STORE?new Response(null,{status:204,headers:{...ALLOW,...noCache}}):json({error:"Acesso negado"},403);
    if(path==="callback"&&req.method==="GET")return await callback(url);
    if(req.headers.get("origin")&&req.headers.get("origin")!==STORE)return json({error:"Acesso negado"},403);
    const user=await admin(req);
    if(!user)return json({error:"Acesso administrativo obrigatório"},401);
    const s=settings();
    if(path==="status"&&req.method==="GET"){
      const rows=await db("ml_connection?owner_id=eq."+encodeURIComponent(user.id)+"&select=seller_id,expires_at,verified_at,scope");
      return json({configured:configured(s),pkce:s.pkce,redirect_uri:REDIRECT,connection:rows[0]||null});
    }
    if(path==="start"&&req.method==="POST"){
      if(!configured(s))return json({error:"Configure ML_APP_ID e ML_CLIENT_SECRET nos secrets da Supabase."},409);
      const state=random(),verifier=s.pkce?random():null;
      // Remove any obsolete attempts and keep only fresh, one-time records.
      await db("ml_oauth_states?expires_at=lt."+encodeURIComponent(new Date().toISOString()),{method:"DELETE"});
      await db("ml_oauth_states",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({state_hash:await hash(state),owner_id:user.id,code_verifier:verifier,expires_at:new Date(Date.now()+10*60*1000).toISOString()})});
      const target=new URL("https://auth.mercadolivre.com.br/authorization");
      target.search=new URLSearchParams({response_type:"code",client_id:s.id,redirect_uri:REDIRECT,state}).toString();
      if(verifier){target.searchParams.set("code_challenge",await hash(verifier));target.searchParams.set("code_challenge_method","S256");}
      return json({authorization_url:target.href});
    }
    return json({error:"Rota não encontrada"},404);
  }catch{
    // Do not log provider responses, authorization codes, tokens or secrets.
    return path==="callback"?safeRedirect("error"):json({error:"Não foi possível concluir a operação."},500);
  }
});
