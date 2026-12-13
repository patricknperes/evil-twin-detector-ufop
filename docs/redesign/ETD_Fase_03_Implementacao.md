# ETD — Redesign / Fase 03

Base: v23.17 + Fase 02. Referências reabertas: `ETD_Design_System_Oficial_v1.html`, manual oficial v1.0 (páginas 9–20) e tokens da Fase 02. Status: biblioteca implementada; integração Vite/Electron pendente. Não houve novas dependências npm.

## Atualização e execução

Feche o aplicativo e faça backup. Extraia `ETD_Redesign_Fase_03_Atualizacao.zip` diretamente na raiz do projeto existente; o ZIP é cumulativo desde a Fase 00 e não contém lockfile. Não extraia a versão completa sobre sua instalação se já possui dados ou configurações locais. Na raiz:

```powershell
npm install
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run check:tailwind
npm --workspace @etd/desktop run test:ui
npm --workspace @etd/desktop run dev:catalog
```

A vitrine React abre em http://127.0.0.1:5174/catalog.html. É uma entrada de desenvolvimento independente do Electron, sem login, IPC, banco de dados, coleta ou gravação de dados reais. Os exemplos são explicitamente simulados, incluindo a exclusão, o cadastro, os gráficos e o limiar. Não use essa entrada como aplicação de produção. Use Ctrl+C para parar o servidor. Para o aplicativo normal: `npm run build:desktop` e `npm run dev:desktop`. O Vite continua usando apenas index.html na build padrão; a vitrine é para desenvolvimento. Não é necessário executar os comandos agora se a opção for validar as fases acumuladas posteriormente. Não execute npm ci antes de sincronizar o lockfile com npm install bem-sucedido.

## Biblioteca (renderer/src/ui/design-system)

- `actions.tsx`: Button (primary, secondary, ghost, danger, icon, disabled, loading), IconButton com nome acessível; tipo padrão button e bloqueio de ações durante processamento.
- `loading.tsx`: Loader circular, pulso e Anomaly 3×3; LoadingPanel, ProgressBar com limites, Skeleton, SkeletonCard; mídia reduced-motion e pausa na vitrine.
- `fields.tsx`: Input (texto, e-mail, número, data, arquivo, somente leitura), SearchInput, PasswordInput, Select, Textarea; label persistente, required, hint, aria-invalid e aria-describedby. A validação de domínio é responsabilidade da tela, não dos componentes.
- `controls.tsx`: Checkbox, Radio, RadioGroup, Switch, Slider; controles nativos, estados e callbacks.
- `surfaces.tsx`: Card, MetricCard (unidade/contexto), EmptyState (initial, no-observations, no-results, error, permission). Cards de sessão, modelo e exportação são composições do Card e dos componentes reutilizáveis, não componentes de domínio duplicados.
- `navigation.tsx`: Sidebar, Navbar, Shell, Tabs com navegação por teclado, Stepper. São primitivas de layout; as rotas e permissões reais serão conectadas na Fase 04. A sidebar compacta/expandida está disponível na vitrine; a estratégia de drawer responsivo definitivo fica para Fase 04.
- `overlays.tsx`: Dialog, ConfirmDialog, DetailsPanel, ContextMenu, Tooltip, AnchoredDisclosure. Dialog usa showModal nativo para foco contido, cancelamento e retorno ao acionador; confirmação destrutiva delega callback e não executa ações por si. Menus usam disclosure de botões (não role=menu) com Tab/Escape, portal ancorado e limites do viewport; o painel também é usado pela central. Tooltip associa aria-describedby ao filho.
- `tables.tsx`: DataTable genérica com renderers, ordenação controlada, região de rolagem; FilterBar, Pagination por offset/limit. O consumidor filtra/ordena/pagina; não há dupla ordenação nem paginação local sobre páginas do servidor. BSSID deve vir da política de mascaramento do consumidor; a biblioteca não altera dados. A tabela MUI X existente permanece até a migração específica.
- `feedback.tsx`: StatusBadge, Alert, ToastProvider, useToast, NotificationCenter controlada. Notificações ainda não ligadas à API de alertas; a integração está prevista na Fase 08. Toasts informativos/sucesso expiram; aviso/falha exigem dispensa. Sem anomalia utiliza tom neutro; suspeita não é ataque confirmado.
- `charts.tsx`: ScientificChart de linha ou barras, ECharts SVG, paleta/tema oficiais, unidade, legenda, limiar opcional, lista textual de valores e valores ausentes preservados. Não calcula score, probabilidade, limiar ou classificação.
- `index.ts`: API pública das famílias, BrandLogo existente e Separator Radix da Fase 01. `design-system.css`: estilos próprios escopados para coexistência com CSS nativo legado e MUI. Tailwind usa fontes explícitas para as novas pastas, sem Preflight. Tokens e SVGs continuam os da Fase 02, sem cópia de fontes. Não há código do Uiverse.

### Decisões de implementação

Uso de controles HTML nativos (inclusive dialog) para as interações desta fase, em vez de adicionar pacotes Radix indisponíveis; a primitiva Separator Radix já existente continua na arquitetura. O estilo combina utilitários Tailwind e CSS próprio escopado para evitar conflitos da cascata com regras MUI/nativas legadas. Não foi usado o CLI shadcn para gerar novas primitivas. Integração real imediata apenas de LoadingState e Pagination por adaptadores que preservam propriedades públicas; o restante está disponível na biblioteca/vitrine, aguardando migração de cada tela. MUI, Emotion, MUI X e arquivos de estilo legados permanecem até Fase 13. ToastProvider é montado na vitrine, não no aplicativo real nesta fase. O backend, Electron principal, IPC, contratos, autenticação, Android, coleta, ML, banco e pipeline científico não foram alterados.

## Validação efetivamente realizada

- Verificação estrutural: OK (14 arquivos exigidos, 15 melhorias rastreadas). TypeScript contratos e Electron: OK. Renderer: os dois erros de dependências da Fase 01 permanecem (`tailwind-merge`, `@radix-ui/react-separator` ausentes na árvore local); sem novos diagnósticos. O teste integral de TypeScript com dependências instaladas ainda não foi realizado.
- Compilador real Tailwind 4.1.10: 32 utilitários e variante dark, fontes explícitas, sem Preflight. Verificação por candidatos explícitos, não scanner Vite.
- 11 casos do novo arquivo `redesign-components.test.tsx` executados com React, Testing Library, jsdom, transpile TypeScript e adaptador de runner/assertions (não Vitest integral). 11 aprovados. ECharts full foi usado no lugar dos imports modulares nesse ensaio; gráficos em jsdom verificaram alternativa textual, não renderização SVG. O arquivo contém testes Vitest normais para execução posterior.
- Chromium, execução isolada dos mesmos TSX/CSS da vitrine (React 18, ReactDOM, Lucide e ECharts full UMD locais; adaptador de tema e Separator simples temporários somente no ensaio, não entregues; fontes de fallback). 12 famílias e 2 SVGs ECharts renderizados; cadastro simulado, Escape e retorno de foco do diálogo, limites do menu, detalhes de linha, filtro, paginação, notificações, troca de tema e ausência de overflow horizontal global a 390×844, 640×440 e 1280×800. Sem erros JavaScript capturados. Não equivale ao catálogo executado pelo Vite, não testa IPC, CSP de produção, Geist real, integração Radix ou MUI, nem certifica acessibilidade.
- Instalação, lockfile sincronizado, Vitest completo, build Vite, testes reais de fontes, integração com MUI, Electron/Windows e regressão das telas pendentes. O bloqueio de registro npm e dependências indisponíveis das fases anteriores permanece. Não foi fabricado lockfile nem incluído node_modules.

Próxima etapa: Fase 04 — conectar a estrutura Sidebar/Navbar, layout responsivo e provedor de feedback ao aplicativo real, preservando rotas, permissões e estados existentes.
