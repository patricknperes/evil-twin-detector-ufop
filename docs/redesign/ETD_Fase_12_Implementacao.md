# ETD — Redesign / Fase 12 — Relatórios, diagnósticos, configurações e interfaces restantes

Base: v23.17 + Fase 11. Referência: Design System oficial ETD v1.0. Status: camada visual implementada; validação integrada pendente.

## Atualização

Feche o aplicativo, faça backup do código e dos dados locais e extraia `ETD_Redesign_Fase_12_Atualizacao.zip` na raiz da instalação. O ZIP acumula as fases 00 a 12 e não inclui lockfile, dependências instaladas ou dados privados. O projeto completo possui uma pasta raiz `evil-twin-detector-2.0`. Na validação integrada, execute na raiz:

```powershell
npm install
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run check:tailwind
npm --workspace @etd/desktop run test:ui -- renderer/src/__tests__/redesign-remaining.test.tsx renderer/src/__tests__/settings-security-v23.test.tsx renderer/src/__tests__/history-observability-v23.test.tsx renderer/src/__tests__/model-diagnostics-v23.test.tsx renderer/src/__tests__/design-system-v23.test.tsx renderer/src/__tests__/redesign-alerts.test.tsx
npm --workspace @etd/desktop run test:ui
npm run build:desktop
npm run dev:desktop
```

## Escopo e decisões

- `ObservabilityPage.tsx` e `observabilityData.tsx`: seis indicadores, distribuição de resultados e elegibilidade em ECharts, contagens exatas e textuais, tabela de tempos por varredura em HTML com rolagem interna e paginação do servidor. Mantidos o filtro de plataforma, consultas periódicas, política de alertas, reconhecimento/dispensa, evidências e sincronização com Navbar. O formulário de relatório usa campos próprios; conserva fontes, CSV/PDF, filtros UTC e estado, reset de filtros ao trocar fonte, máscara padrão e confirmação explícita para exportação sem máscara. Não produz relatório fictício, não altera cálculo de cobertura, tempos ou elegibilidade. Removido apenas o código de colunas de alertas não mais utilizado desde a Fase 08. Se o período for invertido ou a confirmação sem máscara estiver ausente, não chama o IPC.
- `DiagnosticsPage.tsx`: cards de serviço/banco, coletor e permissões, tabela de interfaces e estado de inferência. Consultas independentes, atualização manual e periódica, distinção entre rádio desligado e estado desconhecido, indicação de dados antigos após falha. Não solicita permissões novas nem altera o serviço.
- `SettingsPage.tsx`: seleção de tema claro/escuro/sistema, formulário de preferências com limites existentes de atualização (5 a 120 segundos) e retenção (1 a 3650 dias), máscara de BSSID, persistência e callback originais. Limpeza manual mantém confirmação explícita, bloqueio de preferências não carregadas ou não salvas, e operação irreversível apenas via IPC existente. Nenhuma limpeza automática. O limite de limpeza é mostrado em UTC conforme retornado pelo serviço, em vez de formatar a hora local com rótulo UTC.
- `SecurityPage.tsx`: cabeçalho e alerta próprios, estilos exclusivos do desktop para o componente compartilhado `packages/ui-minimal/src/AdminPanel.tsx`, incluindo cartões, navegação, campos, TOTP e tabelas. O componente compartilhado e todo código Android permanecem idênticos byte a byte; nenhuma mudança de lógica, permissões ou políticas. Preservados MASTER_ADMIN + aal2 para registros administrativos, confirmação nativa de alterações sensíveis, paginação de usuários/auditoria, cadastro e verificação MFA, políticas globais, revisão/arquivamento de metadados do catálogo sem ativação de inferência. O CSS não altera as ações; QR não é registrado em screenshots ou logs novos. A administração não foi reimplementada em componentes React próprios internamente para não duplicar a lógica compartilhada; foi adaptada visualmente via CSS escopado.
- Adaptadores compartilhados `Notice`, `Empty`, `MetricCard`, `Section`, `PageHeader`, `Labeled`, `TechnicalDetails` e `CountChart`: preservação das APIs públicas e migração para a apresentação própria. O DataTable legado, estilos MUI, ThemeProvider/CssBaseline/GlobalStyles e referências antigas não utilizadas permanecem para análise e remoção na Fase 13. `remaining-pages.css`, `main.tsx`, `tailwind.css`: estilos escopados, grade de indicadores 3/2/1, tabela de desempenho com rolagem própria, estados semânticos e fontes oficiais.
- Nenhuma nova dependência, endpoint, canal IPC ou alteração de banco, modelos, scripts, backend, autenticação ou Android. Todos os arquivos fora do renderer permanecem byte a byte idênticos à Fase 11.

## Validação

- 30/30 testes isolados aprovados: 5 novos e 25 regressões de modelo/diagnóstico (4), configurações/segurança/importações (4), histórico/observabilidade (4), fundação visual (3), alertas (10). Testes React/Testing Library/jsdom com adaptador temporário de testes e IPC simulado, não a suíte Vitest integral. Verificação de exportação não mascarada, datas invertidas, limpeza manual confirmada, preferência salva, MFA com código simulado e bloqueio aal1, sincronização de alertas, ausência de dados e contagens zero.
- TypeScript dos contratos e Electron sem erros. Renderer: somente os dois diagnósticos anteriores de dependências ausentes (`tailwind-merge` e `@radix-ui/react-separator`). Tailwind: 32 utilitários + variante dark, sem Preflight.
- Chromium: cinco páginas (relatórios, diagnósticos, configurações, conta/segurança, administração na aba usuários) em 1440×900, 930×650, 640×440 e 390×844, 20 combinações sem rolagem horizontal global; gráficos SVG e captura do formulário de exportação. Verificada a troca para tema escuro nos relatórios. Dados simulados, adaptadores temporários e fontes alternativas. A ausência de overflow global não constitui auditoria completa de acessibilidade ou de todas as abas administrativas; não foram testadas gravações administrativas reais, QR/MFA real, zoom, Android ou Windows.
- Pendências: instalação das dependências anteriores, sincronização do lockfile, fonte Geist, Vitest integral, build Vite, execução Windows/Electron, testes Android, exportações reais, exclusão real, integração com Supabase/MFA e políticas administrativas reais. Não foram executados Pytest ou experimentos científicos. Capturas apenas demonstrativas.

Próxima fase: Fase 13 — Remoção segura das dependências legadas.
