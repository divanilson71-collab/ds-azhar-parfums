# Checkout Pro da Azhar Parfums

O Render publica `loja-com-fotos.html` como a página inicial. A função
`mercado-pago` no Supabase cria a preferência com preço e disponibilidade
consultados no banco. Ela usa a tabela `orders` existente e confirma pedidos
após autenticar a notificação e consultar o pagamento na API do Mercado Pago.

A compra direta é de uma unidade para retirada em Limeira/SP, com horário a
combinar. Para envios, a consulta de disponibilidade e frete segue pelo WhatsApp.

## Homologação sem cobrança

1. Crie ou selecione uma aplicação Checkout Pro em [Suas integrações](https://www.mercadopago.com.br/developers/panel/app).
2. Em Webhooks, selecione a configuração de teste, habilite o evento **Pagamentos**
   e cadastre esta URL no painel:
   `https://qvndacyqxzsdvincwocj.supabase.co/functions/v1/mercado-pago`.
3. Nos [segredos de funções do Supabase](https://supabase.com/dashboard/project/qvndacyqxzsdvincwocj/functions/secrets),
   adicione `MP_ACCESS_TOKEN` com o Access Token de teste e `MP_WEBHOOK_SECRET`
   com a assinatura secreta da configuração de teste. Defina `MP_CHECKOUT_MODE=test`
   e `MP_PICKUP_ENABLED=true` para liberar a opção de retirada. O botão da loja
   passa a exibir **Testar compra**. Mantenha indisponível enquanto as credenciais
   não estiverem prontas.
4. Faça uma compra em janela anônima com a conta compradora e os dados de cartão
   de teste do Mercado Pago. Confirme na loja e na tabela `orders` se o pedido
   passou de `pending` para `paid` com a referência `mercadopago:<id>`. Repita
   com pagamento recusado e confirme que o pedido permanece pendente. Pedidos de
   teste têm `checkout_mode: test` no campo `delivery_address`.
5. Para liberar cobranças, cadastre a URL de produção no Mercado Pago, troque
   o token e a assinatura pelos de produção e defina `MP_CHECKOUT_MODE=live`.
   Para suspender novas compras, defina `MP_PICKUP_ENABLED=false`. A função
   continua recebendo as notificações do modo configurado.

Os testes locais executam com Node.js 24 e HTTP simulado, sem gravar no
Supabase ou chamar o Mercado Pago:

```sh
node tests/mercado-pago.mjs
```

[Documentação oficial do Checkout Pro](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/overview)
