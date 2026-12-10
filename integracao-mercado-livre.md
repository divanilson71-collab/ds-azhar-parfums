# Integração Mercado Livre — AZHAR PARFUMS

Estado: aplicação em revisão; integração não ativa.

## Arquitetura planejada
- Vitrine estática Render permanece independente.
- Implementar callback OAuth no servidor, na URI cadastrada, com validação de state e PKCE quando suportado.
- Usar backend protegido para troca e renovação de tokens. Nunca incluir Client Secret ou tokens no HTML, Git ou logs.
- Restringir operações comerciais ao administrador autenticado; verificar permissões e titularidade.
- Confirmar aprovação e escopos antes de autorizar a conta.
- Mapear IDs internos a anúncios MLB; validar categoria, atributos, GTIN, fotos, volume, origem, estoque físico e logística antes de publicar.
- Calcular tarifas e frete reais; aprovar preço final antes de publicar. Não contratar publicidade.
- Importar pedidos de forma idempotente, proteger dados pessoais e reconciliar estoque. Testar antes de habilitar sincronização automática.

## Critérios de aceite
1. Callback HTTPS funcional e testado.
2. Autorização e renovação seguras.
3. Consulta autenticada da conta vendedora.
4. Validação de um anúncio piloto sem publicação involuntária.
5. Publicação autorizada e teste de importação de pedidos.

Nenhum anúncio ou pagamento foi efetuado por este documento.
