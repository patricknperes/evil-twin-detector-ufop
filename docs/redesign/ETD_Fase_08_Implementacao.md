# ETD — Redesign / Fase 08 — Alertas e central de notificações

Base: v23.17 + Fase 07. Referência: Design System ETD oficial v1.0. Escopo: central global de alertas e seção de alertas da página Métricas e relatórios. Status: implementada; integração real pendente.

## Atualização

Feche a aplicação, faça backup e extraia `ETD_Redesign_Fase_08_Atualizacao.zip` diretamente na raiz do projeto atual. A atualização contém as alterações acumuladas desde a Fase 00, sem lockfile, dependências instaladas ou dados locais. O projeto completo é fornecido separadamente. Na raiz:

```powershell
npm install
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run check:tailwind
npm --workspace @etd/desktop run test:ui -- renderer/src/__tests__/redesign-alerts.test.tsx renderer/src/__tests__/redesign-shell.test.tsx renderer/src/__tests__/redesign-auth.test.tsx
npm --workspace @etd/desktop run test:ui
npm run build:desktop
npm run dev:desktop
```

## Implementação

- `modules/observability/alerts/AlertNotificationCenter.tsx`: substitui o placeholder da Navbar. Consulta `window.etd.observabilityAlerts({limit:5,offset:0,state:'NEW'})` pelo `useResource` existente, com intervalo de atualização das preferências (mínimo de cinco segundos do hook existente). O badge usa `AlertPage.unread`, global e independente da página; mostra 99+ visualmente acima de 99, com total no nome acessível. A prévia contém até cinco alertas novos mais recentes conforme a ordenação do serviço. Link de relatórios antes da lista e indicação da quantidade exibida. Consulta inicial, atualização explícita, resultado vazio confirmado, erro e recuperação. Se a contagem não está disponível, não inventa zero nem apresenta ações sobre dados de consulta com erro. Abrir o painel não reconhece nem dispensa alertas. Não há notificações nativas do sistema, e-mail, som ou push.
- `AlertList.tsx`: lista reutilizada na Navbar e na seção de alertas dos relatórios. Data local, estado persistido, mensagem do serviço, identificação do modelo, referência, análise, observação, alerta, data de tratamento e evidências existentes (título, detalhe, código, tipo). Expansão explícita; navegação para a observação associada pelo callback existente de `App.tsx`. Mantém a preferência de BSSID na página de redes. Nenhuma inferência nova. Ações apenas para NEW. Sem operação em lote: o contrato não fornece uma ação de leitura coletiva. Reconhecer e dispensar são transições finais existentes, não exclusões de registros.
- `AlertCoordinator.tsx`: contexto dentro da estrutura autenticada para compartilhar a revisão de consulta e o bloqueio de ações concorrentes entre Navbar e relatórios; evita duplicações na mesma sessão de interface. Utiliza `window.etd.handleAlert({alert_id,state})` sem atualização otimista da contagem. Atualiza as consultas após sucesso ou falha, inclusive conflito de estado já tratado. Sem armazenamento paralelo de alertas. O contexto é remontado quando a identidade muda e desmontado quando a área autenticada é removida. O backend continua sendo autoridade sobre os estados e validação de identidade.
- `ObservabilityPage.tsx`: seção de alertas migrada para Card, Button, Input, Checkbox, Select, Alert, EmptyState e lista compartilhada. Mantém `alertPolicy`, `saveAlertPolicy`, filtros NEW/ACKNOWLEDGED/DISMISSED/todos e paginação no serviço de 20 registros. Se uma ação esvaziar a última página filtrada, ajusta o offset para uma página existente. Atualiza também os indicadores de overview quando alertas mudam. Intervalo mínimo de repetição preservado de 60 a 86400 s; canal IN_APP intacto. Impede edição da política quando a consulta falha. As seções de desempenho, indicadores, exportação de relatórios e gráficos legados não foram redesenhadas nesta fase.
- `Topbar.tsx`, `DefaultTemplate.tsx`, `App.tsx`: integração com a área autenticada, frequência configurada e navegação para relatórios/observação. Nenhuma nova chamada de alerta na tela de login. Acesso local limitado preservado, sujeito aos controles IPC existentes.
- `alerts.css` e `main.tsx`: estilos escopados seguindo tokens oficiais, até 420 px de largura e 560 px de altura, com adaptação ao viewport e rolagem interna. Painel reutiliza AnchoredDisclosure, fechamento por Escape e retorno de foco. Não cria uma segunda janela Electron.
- `redesign-alerts.test.tsx`, `redesign-shell.test.tsx`, `redesign-auth.test.tsx`: testes novos e atualização das regressões do placeholder e do gate de autenticação.

## Contratos e políticas preservados

`observabilityAlerts`, `handleAlert`, `observabilityOverview`, `alertPolicy`, `saveAlertPolicy`. Somente o serviço pode criar alertas de observações elegíveis acima do limiar. NEW pode ser reconhecido ou dispensado; estados tratados não podem voltar a NEW. Ausência de alertas não confirma segurança; alerta não confirma ataque. Nenhuma alteração em backend, Electron/preload/IPC, contratos, Android, banco de dados, modelo, cooldown ou deduplicação do serviço. Nenhuma dependência nova.

## Validação realizada

- Estrutura estática OK. TypeScript dos contratos e Electron sem erros. Renderer continua com os dois diagnósticos de dependências indisponíveis (`tailwind-merge`, `@radix-ui/react-separator`), sem diagnósticos novos. Tailwind: 32 utilitários + variante dark, compilação explícita sem Preflight.
- 18 casos isolados aprovados: 10 da Fase 08, cinco do shell responsivo, três do layout. Mais 15 regressões de autenticação aprovadas, incluindo gate IPC e verificação de ausência de consulta de alertas antes da identidade permitida. Total 33 casos, executados com React, Testing Library, jsdom, transpile TypeScript e adaptador temporário de testes, usando ponte IPC simulada. Não equivalem à execução integral do Vitest.
- Chromium: componentes React reais do shell, central, varreduras e detalhes de redes; contexto de aparência adaptado, Tailwind compilado, SVGs oficiais e dados fictícios. Contagem 7 com cinco itens visíveis na lista, expansão das evidências, reconhecimento/dispensa, atualização de 7 para 6 e 5, Escape/retorno de foco, tema escuro, navegação ao detalhe com BSSID mascarado, erro de consulta e recuperação. Painel inteiramente dentro do viewport e sem overflow horizontal global em 1440x900, 930x650, 640x440 e 390x844. Nenhum erro JS capturado. Capturas demonstrativas com fontes alternativas. A seção completa de relatórios foi testada em jsdom, não renderizada em Chromium nesta fase.
- Pendências herdadas: instalação das novas dependências das primeiras fases, sincronização do lockfile, TypeScript completo do renderer, Vitest integral, build Vite, fonte Geist e validação Electron/Windows com sessão e serviço reais. Não foram executados testes end-to-end com alertas reais, zoom, leitor de tela ou grande volume de registros. O contador e as mutações foram validados com respostas simuladas, não com banco de dados real. Nenhum registro científico privado foi incluído.

Próxima fase: Fase 09 — Ambientes e sessões científicas.
