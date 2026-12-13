# ETD — Redesign / Fase 05

Base: v23.17 + Fase 04. Referência visual: catálogo oficial `ETD_Design_System_Oficial_v1.html`, fundamentos, formulários, ações, processamento e feedback, e tokens incorporados na Fase 02. Escopo: renderer desktop não autenticado e tela de consulta inicial de identidade. Status: implementação entregue; validação integrada pendente.

## Atualização

Feche o aplicativo e faça backup. Extraia `ETD_Redesign_Fase_05_Atualizacao.zip` diretamente na raiz da instalação existente, substituindo os arquivos indicados. O ZIP é acumulativo desde a Fase 00 e não inclui lockfile, dependências ou dados locais. Para instalação nova, utilize o ZIP completo em uma pasta separada. Na raiz:

```powershell
npm install
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run check:tailwind
npm --workspace @etd/desktop run test:ui -- renderer/src/__tests__/authentication-v23.test.tsx renderer/src/__tests__/auth-gate-phase15.test.tsx renderer/src/__tests__/redesign-auth.test.tsx
npm --workspace @etd/desktop run test:ui
npm run build:desktop
npm run dev:desktop
```

## Implementação

- `modules/authentication/AuthenticationPage.tsx`: troca MUI por Button, Input, PasswordInput e Alert próprios; quatro modos LOGIN, REGISTER, RESET, CHANGE. Preserva `useAuthForm`, payloads, textos existentes, autoComplete, campos obrigatórios, limites, proteção de ações em processamento, configuração indisponível, recuperação obrigatória e mensagens de identidade. Botões Google e navegação mantêm ações existentes. Estado de visibilidade controlado permite ocultar a senha no envio e troca de fluxo; foco vai ao título após trocar de modo.
- `ui/design-system/fields.tsx`: PasswordInput aceita `visible` e `onVisibilityChange` opcionais, mantém comportamento não controlado anterior, fornece aria-pressed ao acionador.
- `ui/templates/AuthTemplate/AuthTemplate.tsx`: layout com marca oficial em branco sobre preto, slogan e descrição, seletor nativo de tema com preferências já persistidas. CSS próprio escopado; sem imports diretos MUI na apresentação de autenticação. Em até 800px, cabeçalho compacto e coluna única; altura reduzida permite rolagem vertical natural, sem ocultar ações. Breakpoint e dimensões são decisões técnicas da fase. Os antigos arquivos de estilo MUI são mantidos para remoção na Fase 13 (ZIP sobreposto não apaga arquivos).
- `ui/templates/AuthTemplate/AuthSplash.tsx`: splash do renderer com logotipo variante do tema, slogan, loader anomaly e status acessível. Nenhum timer artificial, percentual fictício ou janela Electron adicional. Falha na consulta exibe alerta e remove loader. Quando o estado chega, App escolhe o fluxo de identidade ou área autenticada diretamente.
- `App.tsx`: substitui carregamento/feedback legado na parte não autenticada; verifica ausência da ponte segura, evitando spinner infinito nesse caso. Mantém consulta inicial, atualização periódica (15s), foco, visibilidade, rede, condições de acesso AUTHENTICATED/OFFLINE_LIMITED, chamadas protegidas, permissões, rotas e logout. Não modifica a implementação de autenticação, não altera timeout de IPC, não cria bypass nem muda o tratamento de sessões existentes.
- `main.tsx`: importa CSS escopado `ui/templates/AuthTemplate/auth-shell.css`. `__tests__/redesign-auth.test.tsx`: 7 casos novos de regressão.

## Validação realizada

- TypeScript dos contratos e Electron: sem erros. Renderer: somente os dois diagnósticos preexistentes de dependências ausentes (`tailwind-merge` e `@radix-ui/react-separator`). Tailwind: 32 utilitários e variante dark, sem Preflight, compilação por candidatos explícitos.
- 15 casos (5 authentication-v23, 3 auth-gate-phase15, 7 redesign-auth): todos aprovados em execução isolada com React real, MUI, jsdom, Testing Library, transpile TypeScript e adaptador de runner/assertions, com adaptadores de importação de módulos ausentes e ECharts. Chamadas de autenticação são simuladas; não equivale à execução integral Vitest ou a login real. Testes confirmaram que IPC protegido não é chamado nos estados não autenticados e no lookup pendente.
- Chromium: execução isolada de AuthTemplate, AuthenticationPage, AuthSplash, hook useAuthForm real, CSS compilado e SVGs oficiais; adaptador temporário do contexto de tema e ações simuladas. Login inválido, validação nativa de e-mail, ocultação de senha, processamento, registro, recuperação, nova senha obrigatória, retorno de foco e Google simulado. Sem overflow horizontal global nos seis estados (login, cadastro, recuperação, nova senha, splash e erro) em 1440×900, 930×650, 640×440, 390×844. Rolagem vertical esperada nas janelas baixas. Movimento reduzido desativa animação; nenhum erro JS capturado. Capturas não representam autenticação real e usam fontes de fallback.
- Pendências anteriores: instalação e sincronização do lockfile, TypeScript completo do renderer, Vitest integral, build Vite, fontes Geist reais, Electron/Windows, zoom, CSP e autenticação Supabase real (inclusive OAuth no navegador, confirmação, deep link, sessão offline e revogação). Sem dependências novas. Nenhum arquivo de backend, Electron, IPC, Android, contratos, hook compartilhado de identidade, política de autenticação ou pipeline científico foi alterado. Splash só após montar React, não cobre abertura do processo antes do renderer.

Próxima etapa: Fase 06 — Dashboard principal.
