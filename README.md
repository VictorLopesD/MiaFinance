# MiaFinance — SaaS de Controle Financeiro Pessoal e em Casal (Desktop & Mobile PWA)

Aplicação Web Full-Stack SaaS (com suporte PWA instalável em celular e desktop) construída em **Next.js (App Router) + TypeScript + Tailwind CSS + Drizzle ORM + PostgreSQL com Row Level Security (RLS)**.

## Principais Módulos
1. **Dashboard (Visão Mensal)**: 4 KPIs clicáveis, Modo Saldo Livre Acumulado (*Carry-over*) configurável, Banners de Reserva de Emergência e Cofre de Estabilização, Gráfico de Rosca (Doughnut), Tetos Mensais com alertas amarelo/vermelho e Últimos Lançamentos.
2. **Reserva de Emergência (“Pague-se Primeiro”)**: Meta, aporte sugerido, cobertura em meses de custo essencial, aportes/resgates e criação opcional de conta fixa prioritária.
3. **Extrato & Lançamentos**: Filtros combináveis, toggle pago/pendente na linha, parcelamento automático (1x a 24x com ajuste de centavos na última parcela) e modal de escopo para contas recorrentes.
4. **Contas & Pagamentos (Checklist)**: Fonte única de verdade sincronizada com o Extrato, faturas líquidas consolidadas de cartões ativos, validação de pagamento e gestão de contas recorrentes.
5. **Gestão Dinâmica de Cartões & Cofre de Estabilização**: Cartões Ativos vs. Pausados/Cofre, Gerador de Acordo Negociado parcelado, Ranking comparativo visual, cards realistas (zero dados PCI-DSS), ajuste manual de fatura (mês único, repetir N meses, grade 6 meses) e Tabela de Projeção clicável.
6. **Terceiros & Empréstimos**: Área isolada com vínculo de abatimento automático na fatura líquida do cartão.
7. **Simulador de Compra**: Múltiplos itens simultâneos (Débito/Pix e Crédito parcelado), projeção com Carry-over, estimativa de meses futuros vazios e alertas de saldo negativo e estouro de limite.
8. **Importador Inteligente (3 Etapas)**: OFX, CSV, XLSX e PDF (até 5 MB, validação de magic bytes, bloqueio de executáveis/macros VBA, deduplicação SHA-256, detecção de parcelas e transferências internas, descarte imediato do arquivo).
9. **Consultora IA Mia**: Proxy seguro no backend (`@google/genai`), dados 100% anonimizados (zero PII), comandos em linguagem natural com card de confirmação explícita e cota por plano.
10. **Configurações, Assinaturas & LGPD**: Exportação Excel `.xlsx` (3 abas com proteção anti-Formula Injection), Backup `.json` LGPD, 2FA (TOTP + códigos de recuperação), Sessões Ativas, Log de Auditoria, Convites para Modo Casal, Integração Asaas/Stripe com webhooks assinados e Exclusão Definitiva da Conta.

## Como Rodar Localmente (Zero Config)
```bash
npm install
npm run dev
```
Sem `DATABASE_URL` no `.env`, o MiaFinance inicia automaticamente com **PostgreSQL 16 embarcado (PGlite)** persistido em `.data/pglite/` com todas as tabelas e políticas de **Row Level Security (RLS)** ativas.

## Produção (Supabase / Neon / Docker)
1. Copie `.env.example` para `.env` e configure `DATABASE_URL`, `APP_ENCRYPTION_KEY`, `APP_SECRET`, `GEMINI_API_KEY` e as credenciais do gateway (`ASAAS_*` ou `STRIPE_*`).
2. Para rodar PostgreSQL via Docker localmente:
   ```bash
   docker compose up -d
   ```
3. Build de produção:
   ```bash
   npm run build
   npm start
   ```
