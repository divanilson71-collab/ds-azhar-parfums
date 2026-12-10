import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
let handler;
const env = {
  SUPABASE_URL:'https://db.example', SUPABASE_SERVICE_ROLE_KEY:'local-mock',
  MP_ACCESS_TOKEN:'local-mock', MP_WEBHOOK_SECRET:'fixture',
  MP_CHECKOUT_MODE:'test', MP_PICKUP_ENABLED:'true',
};
globalThis.Deno = {env:{get:key=>env[key]}, serve:fn=>handler=fn};
let order;
let amount = 229.9;
let available = true;
let paymentStatus = 'approved';
let liveMode = false;
let updates = 0;
let failed = false;
globalThis.fetch = async (url, init) => {
  const {pathname, searchParams} = new URL(url);
  if (pathname.endsWith('/products')) {
    return Response.json(available ? [{id:'asad',name:'Asad',price_cents:22990}] : []);
  }
  if (pathname === '/checkout/preferences') {
    if (failed) return Response.json({}, {status: 503});
    const body = JSON.parse(init.body);
    assert.equal(body.items[0].unit_price, 229.9);
    assert.equal(body.items[0].currency_id, 'BRL');
    return Response.json({sandbox_init_point:'https://sandbox.mercadopago.com.br/checkout/v1/redirect'});
  }
  if (pathname === '/v1/payments/321') return Response.json({
    status:paymentStatus, currency_id:'BRL', live_mode:liveMode,
    external_reference:order.id, transaction_amount:amount,
  });
  assert.equal(pathname, '/rest/v1/orders');
  if (init.method === 'POST') {
    order = JSON.parse(init.body);
    return Response.json([order]);
  }
  if (init.method === 'PATCH') {
    if (searchParams.get('status') === 'eq.'+order.status &&
        searchParams.get('total_cents') === 'eq.'+order.total_cents) {
      Object.assign(order, JSON.parse(init.body));
      updates++;
    }
    return Response.json([]);
  }
  return Response.json(searchParams.get('id') === 'eq.'+order.id ? [order] : []);
};
await import('../supabase/functions/mercado-pago/index.ts');
const call = (query='',init) => handler(new Request('https://db.example/checkout'+query, init));
const create = priceCents => call('', {
  method:'POST',body:JSON.stringify({productId:'asad',name:'Cliente Teste',email:'test@example.com',priceCents}),
});
const get = async query => (await call(query)).json();
const digest = createHmac('sha256',env.MP_WEBHOOK_SECRET).update('id:321;request-id:req;ts:123;').digest('hex');
const notify = (signature=digest) => call('?data.id=321&source_news=webhooks', {
  method:'POST',headers:{'x-request-id':'req','x-signature':'ts=123,v1='+signature},
  body:JSON.stringify({type:'payment',data:{id:'321'}}),
});
assert.deepEqual(await get(),{enabled:true,test:true});
assert.equal((await create(100)).status,409);
available = false;
assert.equal((await create(22990)).status,409);
available = true;
failed = true;
assert.equal((await create(22990)).status,502);
assert.equal(order,undefined);
failed = false;
const result = await create(22990);
assert.equal(result.status,200);
assert.match((await result.json()).url,/sandbox\.mercadopago/);
const status = '?pedido='+order.id+'&status=approved';
assert.deepEqual(await get(status),{paid:false,cancelled:false});
assert.equal((await notify('0'.repeat(64))).status,401);
paymentStatus = 'rejected';
assert.equal((await notify()).status,200);
paymentStatus = 'approved';
amount = 1;
await notify();
amount = 229.9;
liveMode = true;
await notify();
assert.equal(order.status,'pending');
liveMode = false;
assert.equal((await notify()).status,200);
assert.deepEqual(await get(status),{paid:true,cancelled:false});
await notify();
order.status = 'shipped';
await notify();
assert.equal(updates,1);
assert.equal(order.status,'shipped');
console.log('Checkout simulado: preço, disponibilidade, falha de API, retorno, assinatura, status, valor, modo e duplicidade verificados.');
