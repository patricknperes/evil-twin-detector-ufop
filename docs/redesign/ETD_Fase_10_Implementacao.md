# ETD — Redesign / Fase 10 — Experimentos, datasets, exportações e importações

Base: v23.17 + Fase 09. Referência: Design System oficial ETD v1.0. Status: interface implementada; validação integrada pendente.

## Atualização

Feche o aplicativo e faça backup do projeto e dos dados locais. Extraia `ETD_Redesign_Fase_10_Atualizacao.zip` na raiz da instalação. O ZIP acumula as fases 00 a 10 e não inclui lockfile, dependências instaladas nem dados privados. Quando realizar a validação integrada, na raiz:

```powershell
npm install
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run check:tailwind
npm --workspace @etd/desktop run test:ui -- renderer/src/__tests__/redesign-imports.test.tsx renderer/src/__tests__/scientific-collection-v16.test.tsx
npm --workspace @etd/desktop run test:ui
npm run build:desktop
npm run dev:desktop
```

## Escopo real e implementação

- `HistoricalImportsPage.tsx`, `importColumns.tsx`: migração de MUI/Data Grid para Button, Select, Input, DataTable, Pagination, ProgressBar, StateTag, ConfirmDialog e componentes de monitoramento. Preserva seleção nativa CSV/JSON, lista de 20 arquivos/página, seleção de arquivo, 30 resultados/página, estados STAGED/QUEUED/RUNNING/COMPLETED/FAILED/CANCELLED, consultas de andamento a cada 5 s para o arquivo selecionado em execução, atualização manual e filtro por estado. A seleção não inicia análise automaticamente. Os campos obrigatórios continuam `ssid`, `bssid`, `captured_at_utc`, `platform`, `interface_id`; seis opcionais continuam `signal_dbm`, `channel`, `frequency_mhz`, `security_protocol`, `authentication_type`, `cipher`. Sem preenchimento presumido ou transformação de dados. Bloqueio visual de coluna duplicada (já inválida no backend), início somente com modelo disponível, versão e referência congelada selecionada. Mantém a autoridade do backend sobre autorização, modelo, referência, validação do arquivo, mapeamento e estado.
- Detalhes do arquivo: contagem real de processados, progresso limitado visualmente, cinco contagens do contrato, identificação, hash SHA-256, formato, tamanho em bytes, modelo, referência, hash de artefato e versão do esquema de características quando retornados pelo serviço. Nada é calculado como resultado científico novo. Resultados preservam linha, data UTC, SSID, BSSID mascarado, classificação, evidências/razão, escore (inclusive zero). Não exibe BSSID completo na tabela nem em seu título. Mantém aviso de que anomalia não prova ataque e sem anomalia não prova segurança.
- Cancelamento via ConfirmDialog com confirmação explícita, fechamento por Escape, bloqueio enquanto ocupado, erros dentro do diálogo, proteção síncrona contra envios duplicados no renderer. Relatórios CSV/PDF continuam usando o filtro de estado e seletor nativo do Electron. A política MASTER_ADMIN online com MFA, o escopo por conta e a autorização administrativa continuam sendo aplicados pelo processo principal e serviço. Sem alterar o backend, preservam-se validação SHA-256 do relatório e gravação exclusiva sem sobrescrita. O CSV existente mascara BSSID e pode conter SSIDs; o PDF também contém SSIDs. A UI informa que o destino precisa ser autorizado. Nenhum novo mecanismo de compartilhamento ou exportação de identificadores brutos.
- `SessionExport.tsx`: painel por sessão com estados existentes NOT_EXPORTED, EXPORTED, KEY_REQUIRED, KEY_MISMATCH, INVALID. Mantém exatamente as condições para oferecer exportação: FINISHED, fonte UNCHANGED, observações do AP alvo > 0, sem múltiplas correspondências, sem exportação anterior, consulta sem erro. A ação continua `science.exportSession({session_id,confirm:true})`, com botão explícito e bloqueio de concorrência da Fase 09. Exibe recibo local ou estado verificado pelo serviço, caminhos de JSONL e relatório de qualidade, número de registros e SHA-256, em detalhes expansíveis. Quando a consulta falha, distingue informação anterior da verificação atual. Nunca exibe nem solicita a chave HMAC; nenhuma modificação na verificação de integridade, armazenamento ou pseudonimização. Sem nova opção de sobrescrever arquivos, exportar sessão ativa/cancelada ou aprovar normalidade.
- `ScientificCollectionPage.tsx`: orientação expansível sobre preparação de datasets e experimentos, baseada no README, seção Fluxo científico local consolidado (v17–v21). `scripts/science_collection_cli.py`, `scripts/datasets_cli.py`, `scripts/ml_cli.py` e os gates de manifesto, qualidade, splits por grupos, revisão independente e autorização externa continuam fora do renderer. Não existe contrato para iniciar esses scripts ou consultar uma aprovação de dataset pela interface. Não foram criados botões fictícios, novas rotas ou permissões. Importação histórica administrativa não é dataset de treinamento e não modifica referências/modelos. Nenhum dado ou artefato científico novo é distribuído.
- `historical-imports.css`, `main.tsx`: estilos escopados com tokens oficiais, campos com até três colunas e redução conforme largura, rolagem interna das tabelas, quebra de hashes/paths, tema claro e escuro. Decisão visual: detalhes de rastreabilidade expansíveis; manter mapeamento na área do arquivo em vez de modal, para facilitar consulta dos campos e do progresso. O arquivo legado HistoricalImportsPageStyles.tsx fica para a limpeza da Fase 13.
- `redesign-imports.test.tsx`: dez novos casos de importação e privacidade. Nenhuma alteração nos testes científicos anteriores.

## Validação

- 23/23 casos isolados aprovados: 10 novos de importação + 13 regressões da coleta científica. React, Testing Library, jsdom e adaptador temporário de testes; IPC simulado. Não equivalem à suíte Vitest completa. Verificam consulta com falha, seleção explícita, payload original, referência congelada/modelo disponível, bloqueio de mapeamento duplicado, confirmação de cancelamento, filtro em resultados e relatórios, mascaramento, escore zero, hash e identificador, além das regressões científicas.
- Chromium: página de importação e diálogo de cancelamento em 1440×900, 930×650, 640×440 e 390×844, sem overflow horizontal global ou interno do diálogo; Escape; visualização de resultados, troca de tema, CSV simulado e painel de exportação verificada com relatório de qualidade. Nenhum erro JS capturado. Capturas demonstrativas, com dados fictícios, fontes alternativas e adaptadores de teste. Não houve importação de arquivo real nem gravação real de relatório nesta etapa.
- TypeScript dos contratos e Electron aprovados. Renderer: apenas os dois diagnósticos anteriores de dependências ausentes (`tailwind-merge`, `@radix-ui/react-separator`). Tailwind: 32 utilitários e variante dark, sem Preflight. Integridade dos ZIPs e preservação de arquivos não alterados verificadas.
- Pendências: instalar dependências das fases anteriores, sincronizar lockfile, fonte Geist, Vitest integral, build Vite, execução Windows/Electron, testes reais de MFA/permissão, importação de arquivo, geração CSV/PDF, verificação HMAC/SHA-256 com chave privada real, zoom, leitor de tela e volume elevado de resultados. Não foram executados Pytest nem treinamento/avaliação científicos. Nenhuma nova dependência; backend, IPC, Android, contratos, modelos, algoritmos e scripts científicos inalterados.

Próxima fase: Fase 11 — Modelos e avaliação científica disponível.
