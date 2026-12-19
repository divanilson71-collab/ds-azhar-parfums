# Integração Mercado Livre — AZHAR PARFUMS

## Estado (2026-12-19)
Aplicação informada como em produção pelo titular, mas a autorização OAuth ainda não foi concluída.
A função Mercado Livre e o painel administrativo foram preparados; nenhuma publicação de anúncio, movimentação de estoque ou sincronização automática foi iniciada.

## Configuração manual indispensável
1. No DevCenter do Mercado Livre, confirme o URI HTTPS exatamente:
   https://qvndacyqxzsdvincwocj.supabase.co/functions/v1/mercado-livre/callback
2. Confirme se PKCE está habilitado; o backend usa S256 por padrão. Se a configuração atual do DevCenter estiver desabilitada e não for possível ativá-la, defina ML_PKCE_ENABLED=false nos secrets da Supabase.
3. Regenere o Client Secret caso tenha sido exposto. Em Supabase > Edge Functions > Secrets, adicione ML_APP_ID e ML_CLIENT_SECRET. Nunca cole os valores em Git, HTML ou mensagens.
4. Acesse https://ds-azhar-parfums.onrender.com/#admin com a conta administrativa e clique em Conectar Mercado Livre.
5. Autorize na conta vendedora principal. O callback valida state, PKCE quando habilitado, consulta /users/me, guarda tokens criptografados e retorna ao painel. Entre novamente e consulte o estado.

## Segurança
- Rotas start/status verificam a sessão Supabase e store_admin de app_metadata.
- State aleatório, de uso único, expira em 10 minutos.
- Tokens são armazenados com AES-GCM, chave derivada do Client Secret (rotação exige nova autorização); acesso às tabelas somente pelo backend.
- A rota status não expõe tokens, chaves ou dados pessoais do comprador.
- A função não publica anúncios nem cria pedidos. Renovação automática do token e sincronização ainda são pendências.

## Validação
Teste simulado: node tests/mercado-livre.mjs.
A validação real de autorização requer que o titular configure Client Secret e autorize a conta no Mercado Livre.

## Próximas etapas
- Implementar renovação de token com exclusão mútua e validação de permissões.
- Validar catálogo, GTIN, origem fiscal, estoque, fotos, categoria, taxas e frete.
- Testar um anúncio piloto sem publicação involuntária.
- Publicar somente após aprovação do preço e dos dados; importar pedidos idempotentemente.
