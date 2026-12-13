# ETD — Redesign / Fase 09 — Ambientes e sessões científicas

Base: v23.17 + Fase 08. Referência: Design System oficial ETD v1.0. Status: interface implementada; validação integrada pendente.

## Atualização

Feche o aplicativo e faça backup do projeto e dos dados locais. Extraia `ETD_Redesign_Fase_09_Atualizacao.zip` na raiz da instalação atual. O ZIP acumula as fases 00 a 09, sem lockfile, dependências instaladas ou dados privados. Na raiz, quando for realizar a validação integrada:

```powershell
npm install
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run check:tailwind
npm --workspace @etd/desktop run test:ui -- renderer/src/__tests__/scientific-collection-v16.test.tsx
npm --workspace @etd/desktop run test:ui
npm run build:desktop
npm run dev:desktop
```

## Implementação

- `ScientificCollectionPage.tsx`: migração da área de coleta científica para Button, Input, Select, Textarea, Checkbox, Dialog, LoadingPanel, Card, Alert e EmptyState (via componentes compartilhados de monitoramento). Sem importações diretas de MUI. Três modais de cadastro: novo ambiente, AP autorizado e nova sessão. Abertura explícita, foco inicial, fechamento por Escape ou botão e retorno de foco. Bloqueio de dispensa e de campos durante envio, mensagem de erro dentro do modal com valores preservados. Formulário de AP limpa BSSID exato após cancelar ou concluir; listagem continua exibindo `masked_bssid`. O backend continua sendo autoridade sobre autorização, validação, unicidade e transições. Não há edição/exclusão de ambientes ou APs, pois o contrato não disponibiliza esses métodos.
- Campos e limites originais: código de ambiente em maiúsculas (1–64 caracteres, letras/dígitos, `_` e `-`, começa com letra ou dígito), descrição até 1000 caracteres; AP com identificação até 100, SSID exato até 256, BSSID hexadecimal em seis pares, nota de autorização até 1000 e declaração expressa; sessão com AP, adaptador, nome até 100, condição até 1000, intervalo de 120–86400 s e meta de 1–1000 varreduras. Valores iniciais existentes de 120 s e 10 varreduras. Sem novos parâmetros científicos.
- Mantém `science.list`, `science.details`, `science.createEnvironment`, `science.createAP`, `science.startSession`, `science.closeSession`, `science.exportSession`, `wifiInterfaces`, `getPeriodic`, `configurePeriodic`. Mantém consultas periódicas e atualização manual, seleção de ambiente e atalho para o ambiente com sessão ativa. Uma sessão ativa por perfil; criação bloqueada quando a coleta periódica estiver ligada, houver outro ambiente ativo ou dados necessários estiverem indisponíveis. Não inicia coleta automaticamente ao cadastrar sessão, atingir a meta ou abrir a tela. Ativar usa o adaptador e intervalo planejados; desativar preserva o intervalo atual. Encerramento ou cancelamento exige confirmação explícita, coleta periódica desativada e nenhuma varredura pendente. Confirmação é limpa quando a sessão, contagens relevantes ou estado periódico mudam. Proteção local contra duplo envio por referência síncrona. O serviço continua responsável pelas transições e pela concorrência entre clientes.
- `SessionProgress.tsx`: quatro métricas próprias, barra nativa com tokens oficiais, progresso visual limitado a 100% sem truncar contagens reais; descrição acessível informa o numerador e a meta. Mantém solicitadas, pendentes, falhas/cancelamentos, sem AP alvo, correspondências múltiplas, mesmo SSID/outro BSSID, observações do alvo, ressalvas, canais, frequências e protocolos. Preserva todos os avisos de qualidade e meta não atingida. Outro BSSID não comprova ataque nem identidade do AP. Histórico preserva condição experimental, identificação, datas e estado da sessão.
- Exportação privada existente preservada: apenas FINISHED, origem UNCHANGED, observações do alvo > 0, sem múltiplas correspondências e exportação inexistente; o serviço valida a chave e integridade. Estados EXPORTED, KEY_REQUIRED, KEY_MISMATCH, INVALID e CHANGED_OR_REMOVED mantidos. Não sobrescreve exportações; nenhuma aprovação científica, alteração de chave ou importação automática. O resultado da exportação realizada nesta sessão de UI permanece associado ao card enquanto a consulta ainda não devolve a exportação persistida. A próxima fase poderá redesenhar a experiência de exportações/importações além da coleta, sem duplicar o fluxo existente.
- `scientific-collection.css`, `main.tsx`: estilos escopados, modais de até 620 px (decisão de implementação para campos científicos), rolagem vertical interna, tabela de APs com rolagem local, grid responsivo de métricas baseado na área disponível, tokens e temas existentes. Os antigos arquivos `ScientificCollectionPageStyles.tsx` e `SessionProgressStyles.tsx` são preservados temporariamente para limpeza planejada na Fase 13.
- `scientific-collection-v16.test.tsx`: adaptação das consultas de rótulo aos campos obrigatórios e abertura explícita dos modais, shim de HTMLDialogElement apenas em testes jsdom, sete regressões existentes e seis novos casos.

## Validação

- 13/13 testes isolados aprovados (7 regressões + 6 novos). Executados com React, Testing Library, jsdom e adaptador temporário de testes; IPC simulado. Verificam ambiente, declaração de AP, criação de sessão com payload original, separação entre início da sessão e coleta periódica, ativação planejada, bloqueios de início e encerramento, contagem real acima da meta, exportação/estado de chave e falha de cadastro sem perda de dados. Não equivalem à suíte integral Vitest.
- Chromium: página real e modal de ambiente em 1440×900, 930×650, 640×440 e 390×844, sem overflow horizontal global ou do modal; AP e nova sessão verificados também em 640×440 e 390×844. Foco inicial e retorno após Escape, tema escuro, ativação/desativação periódica, confirmação e encerramento simulados, abertura do modal de nova sessão; nenhum erro JS capturado. Capturas demonstrativas com fontes alternativas e dados fictícios. Não foi executada coleta Wi-Fi real.
- Estrutura estática, TypeScript dos contratos e Electron, Tailwind (32 utilitários + variante dark, sem Preflight) aprovados. Renderer mantém apenas os dois diagnósticos de dependências ausentes (`tailwind-merge`, `@radix-ui/react-separator`), sem diagnósticos novos.
- Pendências: sincronização do lockfile, instalação das dependências das fases anteriores, fonte Geist, Vitest integral, build Vite, integração Windows/Electron, SQLite e exportação real com chave privada, zoom, leitor de tela e volume elevado de sessões. Não foram executados testes Pytest do backend nesta fase. Nenhuma nova dependência. Nenhuma modificação no backend, IPC, Android, contratos, modelo, políticas experimentais ou dados de coleta.

Próxima fase: Fase 10 — Experimentos, datasets, exportações e importações existentes.
