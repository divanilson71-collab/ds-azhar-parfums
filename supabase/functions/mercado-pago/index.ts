const store = 'https://ds-azhar-parfums.onrender.com';
const supabase = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const accessToken = Deno.env.get('MP_ACCESS_TOKEN');
const webhookSecret = Deno.env.get('MP_WEBHOOK_SECRET');
const mode = Deno.env.get('MP_CHECKOUT_MODE');
const enabled = Boolean(accessToken && webhookSecret &&
  (mode === 'test' || mode === 'live') && Deno.env.get('MP_PICKUP_ENABLED') === 'true');
const endpoint = supabase + '/functions/v1/mercado-pago';
const cors = {
  'Access-Control-Allow-Origin': store,
  'Access-Control-Allow-Headers': 'apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Cache-Control': 'no-store',
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: cors });
}

async function request(url: string, headers: Record<string, string>, init: RequestInit = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { ...headers, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error('Serviço externo respondeu ' + response.status);
  return response.json();
}

function db(path: string, init?: RequestInit) {
  return request(supabase + '/rest/v1/' + path, {
    apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, Prefer: 'return=representation',
  }, init);
}

function mp(path: string, init?: RequestInit) {
  return request('https://api.mercadopago.com' + path, {
    Authorization: 'Bearer ' + accessToken,
  }, init);
}

function clean(value: unknown, limit: number) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

async function checkout(req: Request) {
  if (!enabled) return reply({ error: 'Pagamento online temporariamente indisponível.' }, 503);
  const body = await req.json().catch(() => null);
  const productId = clean(body?.productId, 40);
  const name = clean(body?.name, 120);
  const email = clean(body?.email, 254);
  if (!/^[a-z0-9-]+$/.test(productId) || !name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return reply({ error: 'Confira o produto, o nome e o e-mail.' }, 400);
  }

  const [product] = await db('products?select=id,name,price_cents&id=eq.' + productId + '&available=is.true');
  if (!product || !Number.isSafeInteger(product.price_cents) || product.price_cents <= 0) {
    return reply({ error: 'Produto indisponível. Consulte pelo WhatsApp.' }, 409);
  }
  if (body.priceCents !== product.price_cents) {
    return reply({ error: 'O preço mudou. Confira o valor atualizado no catálogo.' }, 409);
  }

  const id = crypto.randomUUID();
  const back = store + '/?pedido=' + id;
  const preference = await mp('/checkout/preferences', {
    method: 'POST',
    body: JSON.stringify({
      items: [{
        id: product.id, title: product.name, quantity: 1,
        unit_price: product.price_cents / 100, currency_id: 'BRL',
      }],
      payer: { email },
      external_reference: id,
      notification_url: endpoint + '?source_news=webhooks',
      back_urls: { success: back, pending: back, failure: back },
      auto_return: 'approved',
      expires: true,
      expiration_date_to: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    }),
  });
  const checkoutUrl = new URL(mode === 'test' ? preference.sandbox_init_point : preference.init_point);
  const host = checkoutUrl.hostname;
  if (checkoutUrl.protocol !== 'https:' ||
      !['www.mercadopago.com.br', 'sandbox.mercadopago.com.br', 'www.mercadopago.com', 'sandbox.mercadopago.com'].includes(host)) {
    throw new Error('Destino de checkout inválido');
  }

  await db('orders', {
    method: 'POST',
    body: JSON.stringify({
      id, customer_name: name, contact: email,
      delivery_address: { method: 'pickup', checkout_mode: mode },
      items: [{ id: product.id, name: product.name, quantity: 1, price_cents: product.price_cents }],
      total_cents: product.price_cents, shipping_cents: 0, status: 'pending',
    }),
  });
  return reply({ url: checkoutUrl.href });
}

async function validSignature(req: Request, paymentId: string) {
  const signature = req.headers.get('x-signature') || '';
  const ts = signature.match(/(?:^|,)\s*ts=(\d+)(?:,|$)/)?.[1];
  const digest = signature.match(/(?:^|,)\s*v1=([a-f0-9]{64})(?:,|$)/i)?.[1];
  const requestId = req.headers.get('x-request-id');
  if (!ts || !digest || !requestId || !webhookSecret) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(webhookSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'],
  );
  const bytes = Uint8Array.from(digest.match(/../g)!, byte => parseInt(byte, 16));
  return crypto.subtle.verify('HMAC', key, bytes,
    encoder.encode('id:' + paymentId + ';request-id:' + requestId + ';ts:' + ts + ';'));
}

async function webhook(req: Request, query: URLSearchParams) {
  if (!accessToken || !webhookSecret || (mode !== 'live' && mode !== 'test')) return reply({}, 503);
  const id = query.get('data.id') || '';
  if (!/^\d{1,30}$/.test(id) || !await validSignature(req, id)) return reply({}, 401);
  const event = await req.json().catch(() => null);
  if (event?.type !== 'payment') return reply({});
  const payment = await mp('/v1/payments/' + id);
  const orderId = payment.external_reference;
  if (payment.status !== 'approved' || payment.currency_id !== 'BRL' ||
      payment.live_mode !== (mode === 'live') || typeof orderId !== 'string' || !uuid.test(orderId)) {
    return reply({});
  }

  const cents = Math.round(Number(payment.transaction_amount) * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) return reply({});
  // The filtered update makes duplicate deliveries safe and preserves fulfillment status.
  await db('orders?id=eq.' + orderId + '&status=eq.pending&total_cents=eq.' + cents +
    '&delivery_address->>checkout_mode=eq.' + mode, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'paid', payment_reference: 'mercadopago:' + id }),
  });
  return reply({});
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const query = new URL(req.url).searchParams;
  try {
    if (req.method === 'POST') {
      return query.has('data.id') || query.has('source_news')
        ? await webhook(req, query) : await checkout(req);
    }
    if (req.method === 'GET') {
      const id = query.get('pedido');
      if (!id) return reply({ enabled, test: enabled && mode === 'test' });
      if (!uuid.test(id)) return reply({}, 404);
      const [order] = await db('orders?select=status,payment_reference&id=eq.' + id +
        '&delivery_address->>method=eq.pickup&delivery_address->>checkout_mode=in.(test,live)');
      if (!order) return reply({}, 404);
      return reply({
        paid: ['paid', 'shipped', 'delivered'].includes(order.status) &&
          order.payment_reference?.startsWith('mercadopago:') === true,
        cancelled: order.status === 'cancelled',
      });
    }
    return reply({}, 405);
  } catch (error) {
    console.error('Checkout:', error instanceof Error ? error.name : 'UnknownError');
    return reply({ error: 'Não foi possível processar a solicitação. Tente novamente.' }, 502);
  }
});
