# ETD — Redesign / Fase 13 — Remoção segura das dependências legadas

Base: v23.17 + Fase 12. Status: remoção no código-fonte concluída; instalação e validação integrada pendentes.

## Atualização de uma instalação existente (Windows)

Feche o ETD, faça backup completo do código e dados locais. Extraia o ZIP de atualização na raiz do projeto existente (a pasta que contém `package.json`). Execute no PowerShell, a partir dessa raiz:

```powershell
node scripts/cleanup-redesign-legacy.cjs --dry-run
node scripts/cleanup-redesign-legacy.cjs --apply
npm install
npm run check:structure
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run check:tailwind
npm --workspace @etd/desktop run test:ui
npm run build:desktop
npm run dev:desktop
```

A primeira execução apenas lista. A segunda exige hashes SHA-256 reconhecidos para todos os arquivos presentes, cria backup verificado fora da raiz (pasta irmã `.etd-redesign-backup-*`) antes de excluir cada arquivo regular individual. Arquivos ausentes são ignorados; alterações locais, links e caminhos redirecionados bloqueiam a limpeza. Não remova arquivos conflitantes às cegas: revise suas alterações, inclusive diferenças CRLF/LF. A operação não é transacional contra mudanças concorrentes; feche o aplicativo e editores e preserve o backup. A lista de 43 caminhos encontra-se em `scripts/redesign-legacy-files.json` (hashes da origem e fases disponíveis). Não há exclusão recursiva, de dados, credenciais, modelos, bancos ou dependências instaladas. O script foi testado no Linux com Node 22; Windows ainda não validado. O ZIP completo já contém somente os arquivos atuais e não exige limpeza.

## Auditoria e mudanças

- 31 arquivos `*Styles.tsx` sem consumidores, 11 arquivos do antigo sistema visual e um DataTable legado removidos. Verificados imports dos arquivos restantes e TypeScript. Componentes compartilhados com interfaces públicas ainda usadas foram preservados. A tabela HTML do Design System permanece.
- Removidas cinco dependências diretas do desktop (`@mui/material`, `@mui/x-data-grid`, `@emotion/react`, `@emotion/styled`, `react-is`) e o override de `react-is` no manifesto raiz. Sem novas dependências. Não há referências aos pacotes/seletores antigos nos TS/TSX/CSS do renderer, nem dependências diretas nos manifests ativos. Referências históricas em documentação e lista de limpeza são intencionais.
- `AppProviders.tsx`: contexto React próprio, preserva `useAppearance`, chave `etd.appearance.theme`, modos claro/escuro/sistema, acompanhamento do sistema, atributo `data-etd-theme` e restauração de variáveis anteriores ao desmontar. Variáveis aplicadas diretamente em `document.documentElement.style` no layout effect. `ui/tokens/theme.ts` deriva as variáveis dos tokens oficiais de cores, tipografia e ícones; aliases existentes preservados, dimensões originais da fundação mantidas. CSS nativo substitui CssBaseline/GlobalStyles, incluindo esquema de cores, foco, forced-colors e movimento reduzido. Tailwind continua sem Preflight para preservar estilos e HTML administrativo compartilhado. Testes da fundação foram atualizados para verificar os tokens aplicados no DOM e o CSS nativo, em vez do provedor removido; corrigida a simulação de mudança de `matchMedia` para atualizar `matches`.
- Nenhum arquivo Android, backend, contratos, IPC, Electron, dados científicos, algoritmo ou scripts de pesquisa alterado.

## Validação realizada

- 39/39 testes isolados aprovados (30 regressões da Fase 12 + 5 casos de tokens e 4 de acessibilidade). React/Testing Library/jsdom com adaptador temporário de testes; IPC simulado; carregamento de imports legados bloqueado pelo adaptador. Não é a suíte Vitest completa.
- Chromium: cinco páginas (relatórios, diagnósticos, configurações, segurança e administração na aba usuários) × quatro resoluções (1440×900, 930×650, 640×440, 390×844), sem overflow horizontal global. Provedor real da Fase 13, verificados valores de cor no documento e `color-scheme` escuro; fontes alternativas e adaptadores temporários para dependências ausentes. Persistência testada em jsdom. Capturas não representam integração real.
- TypeScript dos contratos e Electron, estrutura estática e compilação Tailwind (32 utilitários + variante dark, sem Preflight): aprovados. Renderer: somente os dois erros de módulos ausentes (`tailwind-merge`, `@radix-ui/react-separator`).
- Seis verificações de limpeza: dry-run sem exclusão, conflito bloqueia tudo, link bloqueado, 43 backups idênticos, atualização + limpeza reproduz projeto completo, segunda execução idempotente. Ensaios em cópia temporária Linux, sem dados reais.
- Lockfile: permanece idêntico ao anterior, contém 26 entradas de pacotes dos grupos legados (incluindo fontes anteriores), e NÃO está sincronizado com os manifests. `npm install --package-lock-only --ignore-scripts --offline --no-audit --no-fund` falhou com ENOTCACHED para `@fontsource-variable/geist`. Não foi produzido lockfile artificial. O ZIP de atualização não inclui lockfile; o completo mantém o histórico. Execute `npm install` (não `npm ci` antes da sincronização) e verifique `npm ls @mui/material @mui/x-data-grid @emotion/react @emotion/styled` para confirmar que as dependências foram realmente removidas da instalação. Não foi demonstrada remoção física dos pacotes ou redução do bundle.
- Pendências: instalação real, sincronização do lockfile, TypeScript completo, Vitest integral, build Vite, fontes Geist, execução Windows/Electron e Android, testes integrados com serviço/autenticação/dados reais. Não executados experimentos científicos.

Próxima fase: Fase 14 — Validação integrada.
