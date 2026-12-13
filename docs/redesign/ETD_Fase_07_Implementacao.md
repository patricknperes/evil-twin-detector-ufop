# ETD — Redesign / Fase 07 — Monitoramento e histórico

Base: v23.17 + Fase 06. Referência: Design System ETD oficial v1.0, tokens da Fase 02, biblioteca da Fase 03 e shell responsivo da Fase 04. Escopo: varreduras, redes observadas e histórico no renderer desktop. Status: implementada; validação integrada pendente.

## Atualização

Feche a aplicação, faça backup e extraia `ETD_Redesign_Fase_07_Atualizacao.zip` diretamente na raiz do projeto atual. O pacote contém as alterações acumuladas desde a Fase 00; não contém lockfile, dependências instaladas ou dados locais. O projeto completo é fornecido separadamente para instalação limpa. Na raiz:

```powershell
npm install
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run check:tailwind
npm --workspace @etd/desktop run test:ui -- renderer/src/__tests__/operational-v23.test.tsx renderer/src/__tests__/redesign-monitoring.test.tsx
npm --workspace @etd/desktop run test:ui
npm run build:desktop
npm run dev:desktop
```

## Implementação

- `modules/scans/ScanPage.tsx`: apresenta coleta manual, seleção da interface, início explícito, cancelamento da varredura ativa, estado do coletor e permissões, configuração periódica com intervalo de 120 a 86400 segundos, mensagens de sucesso e falha, filtros de estado, paginação e observações da varredura selecionada. Os handlers, consultas e parâmetros existentes foram mantidos; nenhum início automático. Estado de consulta ainda não concluída não é apresentado como ausência de varredura. Feedback de operação ocupada e bloqueio dos campos da periodicidade durante ação. A lista de observações selecionadas continua limitada à primeira página de 20, com indicação de consulta completa em Redes.
- `modules/networks/NetworkPage.tsx`: filtros de SSID/BSSID, segurança exata, estado de análise, datas UTC; aplicar, limpar, atualizar, paginação e detalhes. Preserva todos os atributos observacionais, evidências, análises e histórico de até 20 registros do mesmo par SSID/BSSID. Mascaramento antes de criar as linhas e no detalhe; não remove dados brutos do serviço ou da memória da aplicação. RSSI indisponível mantém —; cache desconhecido continua não verificado. Não há inferência de segurança por intensidade de sinal.
- `modules/history/HistoryPage.tsx`: mantém alternância entre análises e varreduras, filtros no servidor, reinicialização dos filtros ao alternar tipo, datas UTC e detalhes com elegibilidade, escore, limiar, versão, hash, origem, referência, tempos, características e evidências. Preserva consulta separada de evidências, fallback para códigos e navegação para observação associada. Nenhuma alteração científica.
- `scanColumns.tsx`, `networkColumns.tsx`, `historyColumns.tsx`: substituem GridColDef e Data Grid por colunas controladas e tabela HTML semântica do Design System, preservando campos, ordem, formatação e callbacks. Não adiciona ordenação local (desativada na tabela original). Paginação de 20 registros continua no serviço. Ações de linha focáveis por Tab, cabeçalhos de coluna e região de rolagem com nome acessível. IDs e valores de RSSI, escore e canal são apresentados com tratamento técnico. Não exporta nem modifica os registros.
- `ui/design-system/monitoring.tsx` e `monitoring.css`: composição comum dos cabeçalhos, cards, feedback, estados vazios e detalhes. Layout adaptado à largura útil do conteúdo (760 px para painéis empilhados e 440 px para detalhes em uma coluna). Rolagem horizontal e vertical localizada nas tabelas, largura mínima para evitar quebra letra por letra nos estados e identificadores. `main.tsx` importa o CSS. Os arquivos antigos de estilo permanecem para remoção segura na Fase 13.
- `ui/components/StateTag/StateTag.tsx`: adaptação compartilhada para StatusBadge oficial; mesmos rótulos e tons semânticos, inclusive neutralidade de Sem anomalia e Contexto insuficiente. `ui/components/SignalStrength/SignalStrength.tsx` e `design-system.css`: indicador visual neutro, ícone Lucide e valor medido, faixas e tratamento de dados ausentes preservados. Esses dois componentes compartilhados também atualizam a aparência dos consumidores legados, sem mudar seus contratos. As páginas restantes ainda podem utilizar MUI/Data Grid até suas fases respectivas.
- `__tests__/redesign-monitoring.test.tsx`: oito regressões novas; quatro testes operacionais preexistentes preservados.

## Contratos utilizados (sem alterações)

`scannerStatus`, `wifiInterfaces`, `startScan`, `cancelScan`, `configurePeriodic`, `uiScans`, `uiNetworks`, `networkDetails`, `uiAnalyses`, `analysisDetails`, `analysisEvidence`. Mesmos parâmetros, filtros, ids e callbacks existentes. `useResource` e frequência de atualização não foram modificados. Nenhuma modificação de autenticação, IPC, Android, backend, banco de dados ou algoritmos.

## Validação realizada

- TypeScript de contratos e Electron: sem erros. Renderer: somente os dois diagnósticos preexistentes de dependências indisponíveis (`tailwind-merge`, `@radix-ui/react-separator`). Tailwind: 32 utilitários + variante dark, sem Preflight, por compilação de candidatos explícitos.
- 12 casos (4 `operational-v23` + 8 `redesign-monitoring`): aprovados com React real, Testing Library, jsdom e TypeScript transpilado em runner isolado com adaptador de Vitest/assertions e ponte IPC simulada. Verificam mascaramento, RSSI, início exclusivamente explícito, cancelamento, periodicidade, filtro e paginação de servidor, transições de detalhe, evidências, filtro UTC, troca de tipo de histórico e erro distinto de estado vazio. Não equivale ao Vitest integral.
- Chromium: componentes reais das três páginas e shell, CSS Tailwind compilado, SVGs oficiais, contexto de aparência adaptado, bridge fictício. Navegação varredura → observações → detalhe, mascaramento no DOM, retorno, tema escuro e 12 combinações página/resolução (1440×900, 930×650, 640×440, 390×844). Sem overflow horizontal global ou erro JS capturado. Rolagem local nas tabelas é intencional. Fontes alternativas nas capturas; datas e dados de demonstração não são coleta real. Testes de zoom, leitor de tela, grandes volumes e integração real pendentes.
- Pendências herdadas: instalação das dependências, sincronização do lockfile, TypeScript completo do renderer, Vitest integral, Vite, Geist e Electron/Windows com serviço e sessão reais. Nenhuma dependência nova. Nenhum dado científico real foi usado em testes ou incluído na atualização.

Próxima fase: Fase 08 — Alertas e central de notificações, integração com o serviço local.
