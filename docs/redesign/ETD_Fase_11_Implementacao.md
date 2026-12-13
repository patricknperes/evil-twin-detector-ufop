# ETD — Redesign / Fase 11 — Modelos e avaliação científica

Base: v23.17 + Fase 10. Referência: Design System oficial ETD v1.0. Status: interface implementada; validação integrada pendente.

## Atualização

Feche o aplicativo, faça backup do projeto e dos dados locais e extraia `ETD_Redesign_Fase_11_Atualizacao.zip` na raiz da instalação. O ZIP acumula as fases 00 a 11 e não inclui lockfile, dependências instaladas ou dados privados. Na validação integrada, execute na raiz:

```powershell
npm install
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run check:tailwind
npm --workspace @etd/desktop run test:ui -- renderer/src/__tests__/redesign-model.test.tsx renderer/src/__tests__/model-diagnostics-v23.test.tsx
npm --workspace @etd/desktop run test:ui
npm run build:desktop
npm run dev:desktop
```

## Escopo e decisões

- `ModelPage.tsx`: substituição de Button/estilos MUI e componentes legados por Button, StatusBadge, DataTable e componentes de monitoramento do ETD. Preserva a rota e as propriedades públicas `refreshSeconds`, `maskBssid`, as consultas `window.etd.modelState()` e `window.etd.referenceHistory()`, a atualização manual simultânea das duas consultas e o polling existente. Nenhuma nova operação IPC, dependência ou alteração de regra científica.
- Modelo: estado de disponibilidade, motivo, identificador, versão, esquema de características, limiar e SHA-256. O limiar é apresentado exatamente como retornado, inclusive zero ou negativo; ausente é representado por travessão. Sem arredondamento, calibração, ajuste ou cálculo no renderer. A disponibilidade não certifica segurança. O hash identifica o artefato informado pelo serviço; a tela não recalcula nem confirma independentemente sua integridade. Falhas de consulta são separadas da indisponibilidade reportada; consultas de referências e modelo permanecem independentes e informações anteriores são sinalizadas como não confirmadas se uma atualização periódica falhar.
- Referências: mantém SSID, contexto, versão, aprovação registrada, BSSIDs e segurança; inclui identificador e indicador de revisão congelada já presentes em TrustedReference. A quantidade exibida é da resposta, limitada aos 30 registros retornados por padrão pelo serviço, não o total do banco. Não há filtro de vigência nem contagem de referências ativas, porque os eventos de aprovação/revogação não fazem parte da resposta IPC. Revisão congelada não é sinônimo de referência ativa. Mascaramento de BSSID ocorre antes de renderizar as células, conforme preferência existente. Não adiciona exposição do campo de identidade do aprovador. Não permite aprovar, editar ou revogar pela interface.
- Avaliação: orientação expansível baseada no README (fluxo científico consolidado v17–v21) e contratos existentes. Treinamento compara One-Class SVM e Isolation Forest, scaler ajustado no treino, limiar na validação; teste normal reservado uma única vez após autorização; avaliação rotulada independente exige revisão de rótulos e grupos físicos distintos; cobertura e métricas de observações elegíveis não equivalem a desempenho em produção. Verificação de runtime desktop, revisão independente e release com pin explícito continuam nas ferramentas `ml_cli.py`, `verify_frozen_desktop_runtime.py`, `prepare_reviewed_desktop_release.py`, `model_release_cli.py` e `reference_cli.py`. Apenas instruções de ajuda são apresentadas, sem execução de comandos, importação de joblib ou novos controles de aprovação. Não existe IPC de relatório de avaliação/manifesto completo; portanto não se apresentam métricas de precisão, recall, F1, AUC, algoritmo efetivamente ativado, status de revisão independente ou paridade Android sem dados. Nenhum novo resultado, modelo ou dataset é distribuído.
- `model.css`, `main.tsx`: estilos escopados, tokens de tema, tipografia técnica, quebra de hashes e identificadores, colunas adaptativas e tabela com rolagem própria. Decisão visual: destacar estado/limiar, agrupar metadados e usar detalhes nativos expansíveis para orientações. O arquivo legado `ModelPageStyles.tsx` foi mantido para limpeza na Fase 13.
- `redesign-model.test.tsx`: seis novos testes; os quatro casos existentes de modelo e diagnóstico não foram alterados.

## Validação

- 10/10 testes isolados aprovados: seis novos + quatro regressões. React, Testing Library e jsdom com adaptador de testes temporário e IPC simulado, não a suíte Vitest completa. Metadados e limiar negativo/zero/ausente, atualização manual das duas consultas, falha independente, BSSID conforme preferência, revisão congelada sem alegação de vigência, ausência de ações de aprovação e métricas inventadas, estados de diagnóstico existentes.
- Chromium: renderização da página em 1440×900, 930×650, 640×440 e 390×844, sem overflow horizontal global e tabela contida; temas claro/escuro, expansão das orientações, modelo bloqueado e falha de consulta preservando a lista de referências. Nenhum erro JavaScript capturado. Capturas com dados fictícios, adaptadores temporários e fontes alternativas; não são resultados científicos reais.
- TypeScript dos contratos e Electron sem erros. Renderer: somente os dois diagnósticos anteriores de dependências ausentes (`tailwind-merge`, `@radix-ui/react-separator`). Tailwind: 32 utilitários + variante dark, sem Preflight. Integridade dos ZIPs e equivalência cumulativa verificadas.
- Pendências: instalação das dependências anteriores, sincronização do lockfile, fonte Geist, Vitest integral, build Vite, execução Windows/Electron, consulta de modelos e referências reais, acessibilidade com leitor de tela, zoom e volume de dados. Nenhum treinamento, avaliação empírica, verificação criptográfica real ou ativação de modelos foi executado nesta fase. Backend, IPC, Android, contratos, algoritmos, scripts científicos e dados permanecem inalterados. Não foram executados Pytest ou testes integrados no Windows.

Próxima fase: Fase 12 — Relatórios, diagnósticos, configurações e interfaces restantes.
