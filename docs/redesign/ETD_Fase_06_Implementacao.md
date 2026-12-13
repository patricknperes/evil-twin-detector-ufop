# ETD — Redesign / Fase 06 — Dashboard principal

Base: v23.17 + Fase 05. Referência: catálogo oficial ETD v1.0, tokens da Fase 02, biblioteca da Fase 03 e shell responsivo da Fase 04. Escopo: página Dashboard do renderer desktop. Status: implementada; validação integrada pendente.

## Atualização

Feche a aplicação, faça backup e extraia `ETD_Redesign_Fase_06_Atualizacao.zip` diretamente na raiz do projeto existente. O ZIP contém as alterações acumuladas desde a Fase 00, sem lockfile, dependências instaladas ou dados locais. O projeto completo é fornecido separadamente para instalação limpa. Na raiz:

```powershell
npm install
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run check:tailwind
npm --workspace @etd/desktop run test:ui -- renderer/src/__tests__/dashboard-v23.test.tsx renderer/src/__tests__/redesign-dashboard.test.tsx
npm --workspace @etd/desktop run test:ui
npm run build:desktop
npm run dev:desktop
```

## Implementação

- `modules/dashboard/DashboardPage.tsx`: utiliza Button, MetricCard, Card, Alert, StatusBadge, EmptyState, Skeleton e LoadingPanel da biblioteca própria, sem dependência direta de MUI. Mantém seis indicadores, estado do coletor, varredura ativa, periodicidade, modelo, adaptadores Wi-Fi, última varredura, histórico recente e ações de navegação existentes. Não inicia varredura automaticamente. A ação Atualizar recarrega as cinco consultas; intervalo de atualização e hook useResource preservados. As consultas independentes de adaptadores e atividade ficam visíveis mesmo se a consulta agrupada de resumo, coletor e modelo falhar. Mantém o comportamento anterior de retenção de dados durante falha periódica e de limpeza na atualização explícita do hook; não altera hook compartilhado. Sem chamadas novas de escrita.
- `modules/dashboard/dashboardMetrics.ts`: mantém categorias e cálculos residuais, exporta verificação de contagem inteira não negativa segura. Valores individuais inválidos são apresentados como indisponíveis (—), com aviso, não como zero. Distribuições inconsistentes são omitidas, sem normalização artificial. Zeros válidos permanecem zeros. Resultados residuais não equivalem a redes seguras; observações não equivalem a redes únicas; suspeitas não confirmam ataque. Não há métricas de tendência ou taxa inventadas.
- `ui/design-system/DistributionChart.tsx`: nova visualização horizontal de contagens via ECharts SVG, cores semânticas do tema e lista textual sempre visível, sem dependência de ponteiro ou cor. Distribuições válidas com zeros não exibem barras artificiais. A visualização tem margem de segurança e rótulos completos na lista textual, inclusive quando o eixo for truncado. ResizeObserver e descarte da instância. Gráfico existente de outras páginas preservado.
- `ui/design-system/surfaces.tsx`: Card aceita `headingLevel` opcional (2 ou 3), default anterior 3; dashboard usa h2. `index.ts`: exportação de DistributionChart. `design-system.css`: estilos escopados da visualização e do título do Card. `modules/dashboard/dashboard.css`: regras de layout por largura útil do conteúdo via container queries (3, 2 ou 1 coluna de métricas; painéis adaptativos). Tipografia e cores do ETD. Breakpoints de 900, 720 e 360 px de área útil e dimensões dos cards são decisões técnicas desta fase. `main.tsx`: importa CSS do dashboard. Arquivos legados de estilo são mantidos para remoção segura na Fase 13; ZIP sobreposto não apaga arquivos.
- `__tests__/redesign-dashboard.test.tsx`: sete regressões novas. Os quatro casos anteriores permanecem intactos.

## Fonte dos dados

- `window.etd.dashboard()` — scans_total, observations_total, analyses_total, suspicion_total, inconclusive_total, failed_scans, completed_scans, last_scan.
- `window.etd.scannerStatus()` — coletor, razão, varredura ativa e periodicidade.
- `window.etd.modelState()` — disponibilidade, ID, versão e motivo.
- `window.etd.wifiInterfaces()` — interfaces, descrições, estados e rádio.
- `window.etd.uiScans({limit:5,offset:0})` — atividade recente, sem filtros.

## Validação realizada

- TypeScript de contratos e Electron: sem erros. Renderer: somente dois diagnósticos preexistentes de dependências indisponíveis (tailwind-merge e @radix-ui/react-separator). Tailwind: 32 utilitários, variante dark, sem Preflight, por compilação de candidatos explícitos.
- 11 casos (4 dashboard-v23 + 7 redesign-dashboard): aprovados em execução isolada com React real, Testing Library, jsdom, TypeScript transpilado e adaptador de runner/assertions. Importações indisponíveis e ECharts modular adaptadas no ambiente de teste; chamadas de bridge simuladas. Não equivale à suíte Vitest integral ou à integração com backend real.
- Chromium: DashboardPage e DefaultTemplate reais com React e ECharts SVG, CSS compilado, SVGs oficiais, contexto de aparência adaptado e bridge simulado. Dois gráficos renderizados, troca de tema, atualização das cinco consultas, navegação, detalhes, zeros e falha de resumo com outras consultas disponíveis. Sem overflow horizontal global nas quatro resoluções testadas: 1440×900, 930×650, 640×440 e 390×844. Sem erros JS capturados. Capturas de página completa usam dados fictícios e fontes de fallback; não demonstram métricas coletadas do usuário ou execução real do Electron. Testes de zoom e de valores extremos ainda pendentes.
- Pendências herdadas: instalação e sincronização do lockfile, TypeScript completo do renderer, Vitest integral, build Vite, fontes Geist reais, CSP e Electron/Windows com serviço local e autenticação reais. Nenhuma dependência nova. Backend, Electron, IPC, Android, contratos, hook de identidade, dados e algoritmos científicos preservados byte a byte. Sem mudanças de política ou coleta. Próxima fase: Fase 07 — Monitoramento e histórico.
