# ETD — Redesign / Fase 04

Base: v23.17 + Fase 03. Referência visual reaberta: `ETD_Design_System_Oficial_v1.html`, família “Navegação e estrutura”, e tokens oficiais existentes no código. Escopo: shell desktop autenticado ou offline limitado. Status: implementação entregue; validação integrada pendente.

## Atualização

Feche o aplicativo e faça backup. Extraia `ETD_Redesign_Fase_04_Atualizacao.zip` diretamente na raiz da instalação existente, substituindo os arquivos indicados. O ZIP é acumulativo desde a Fase 00 e não inclui lockfile, dependências ou dados locais. Para uma instalação nova, utilize o ZIP completo em uma pasta separada. Na raiz:

```powershell
npm install
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run check:tailwind
npm --workspace @etd/desktop run test:ui
npm run build:desktop
npm run dev:desktop
```

Caso as dependências anteriores já estejam instaladas, a Fase 04 não acrescenta novos pacotes. A Fase 05 permanece responsável pelo fluxo visual do login e splash.

## Implementação

- `ui/design-system/navigation.tsx`: amplia Sidebar, Navbar e Shell com extensões opcionais (rodapé, ids, rótulos, ações, classes e ícone de abertura) sem quebrar a vitrine existente.
- `ui/layoutComponents/Sidebar/Sidebar.tsx`: conecta a primitiva às rotas recebidas do App. Ícones Lucide, logotipo horizontal/símbolo conforme tema e largura, indicação da rota ativa, nomes acessíveis e controle de recolhimento; conta, estado da sessão e saída preservados. Não cria rotas administrativas por conta própria.
- `ui/layoutComponents/Topbar/Topbar.tsx`: Navbar com contexto da página, estado real do serviço, sessão limitada, seletor nativo Tema (Sistema/Claro/Escuro), botão de notificações e acesso ao relatório existente. A central informa que a conexão aos alertas ainda não existe; não exibe contagem fictícia nem consulta novos canais IPC. A Fase 08 integrará dados e ações de alertas.
- `ui/templates/DefaultTemplate/DefaultTemplate.tsx`: shell real, ToastProvider de sessão, alertas semânticos de autenticação/serviço, skip link, landmark main, foco após navegação, rodapé científico. Menu modal nativo à esquerda para largura até 800px, fechamento por Escape, clique no fundo, botão, navegação ou mudança para janela larga. Foco retorna ao acionador no fechamento ou ao conteúdo após seleção; preferência wide preservada. O menu é um único conjunto de rotas visíveis por vez. O ToastProvider está disponível, mas não gera notificações fictícias nem substitui eventos existentes.
- `ui/layoutComponents/application-shell.css`: largura de 240px expandida e 72px recolhida; drawer até 320px; navegação interna rolável, cabeçalho global, conteúdo flexível, estilos escopados e adaptação para alturas reduzidas. Navbar deixa de ser sticky nas janelas estreitas ou baixas para preservar área útil. Breakpoint 800px e dimensões são escolhas técnicas desta fase. As telas legadas continuam com MUI; arquivos antigos de estilo são mantidos para remoção segura na Fase 13 (ZIP sobreposto não apaga arquivos).
- `main.tsx`, `ui/tailwind.css`, `scripts/check-tailwind.cjs`: importação do CSS novo e inclusão explícita das pastas de layout no scanner Tailwind; Preflight continua desabilitado.
- `__tests__/layout-v23.test.tsx`: adapta somente a interação de tema ao select nativo; `__tests__/redesign-shell.test.tsx`: cinco novos casos de regressão do shell.

## Validação realizada

- TypeScript dos contratos e Electron: sem erros. Renderer: somente os dois erros preexistentes de dependências ausentes (`tailwind-merge` e `@radix-ui/react-separator`), sem novos diagnósticos. Não equivale à validação completa.
- Compilador Tailwind 4.1.10: 32 utilitários e variante dark, fontes explícitas, sem Preflight. Verificação por candidatos explícitos.
- 12 casos dos arquivos `layout-v23.test.tsx`, `accessibility-v23.test.tsx` e `redesign-shell.test.tsx`: 12 aprovados em execução isolada com React real, MUI, jsdom, Testing Library, transpile TypeScript e adaptador de runner/assertions. O diálogo em jsdom utiliza mock de showModal/close. Não é a execução integral do Vitest.
- Chromium: execução isolada do shell real TSX/CSS e SVGs oficiais com conteúdo de exemplo, React/ReactDOM/Lucide locais e adaptador temporário de tema, tokens CSS reais e fontes de fallback. Testes de recolher/expandir, foco ao navegar, mudança de tema, drawer nativo, Escape e retorno de foco, mudança de largura com drawer aberto, painel de notificações dentro do viewport. Sem overflow horizontal global em 1440×900, 930×650, 640×440 e 390×844; sem erros JS capturados. As capturas mostram a estrutura, não o dashboard definitivo nem o aplicativo conectado a dados reais. Não testam todas as telas legadas, CSP, IPC ou Electron.
- Pendências: instalação e sincronização de lockfile da Fase 01/02, renderer TypeScript com todas as dependências, Vitest integral, build Vite, fonte Geist real, regressão de telas legadas, integração Electron/Windows e zoom. Nenhuma dependência nova nesta fase. Não foram modificados App.tsx, rotas, regras de autorização, autenticação, backend, IPC, contratos, banco, Android ou pipeline científico.

Próxima etapa: Fase 05 — Login, autenticação e splash screen.
