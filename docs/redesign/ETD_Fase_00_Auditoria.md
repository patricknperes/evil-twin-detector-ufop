# ETD — Fase 00: auditoria e planejamento técnico

**Base:** v23.17 (README do ZIP `evil-twin-detector-2.0.zip`). **Identidade:** Brand Assets v12 / Design System Oficial v1.0, aprovação visual de 25/11/2026. **Escopo:** desktop; Android não será redesenhado nesta rodada.

## 1. Evidências e limites

Inspeção do código, manifestos, lockfile, rotas, componentes, IPC, testes e registro oficial de aprovação. Foram usados 114 arquivos TS/TSX do renderer, incluindo 16 arquivos de testes; 60 contêm referências a MUI/Emotion (inclusive um teste). Há 12 rotas operacionais, duas restritas a MASTER_ADMIN. A autenticação é um fluxo anterior às rotas, não uma décima terceira rota. O ZIP inclui dependências Windows, `.venv` e caches; não os redistribuir em futuras entregas. Nenhum arquivo de origem foi modificado.

### Linha de base executada

| Verificação | Resultado |
|---|---|
| `python scripts/check_structure.py` | OK: 14 arquivos requeridos, 15 melhorias rastreadas |
| `python scripts/check_phase14_static.py` | Falha de decodificação UTF-8 em JSON de resultados UTF-16 LE com BOM (`research/results/lab_celular_01_20261123_222307.json`) |
| TypeScript dos contratos | exit 0 |
| TypeScript do Electron | exit 0 |
| TypeScript do renderer | exit 2, dois erros: TS2769 e TS2307 |
| TypeScript Android | exit 2, TS2379 em `web/src/auth.ts:88` |
| Vitest, Pytest, build, Electron, hardware, Supabase real | Não executados nesta auditoria |

O TypeScript foi executado em cópia temporária Linux com o compilador e dependências JS extraídos do ZIP e reconstrução local do link de workspace `@etd/contracts`. Isso não constitui teste Windows, nem instalação npm limpa. Os binários esbuild/Rollup arquivados são Windows. O lockfile presente possui 611 entradas e declara as dependências atuais do desktop; a advertência histórica no README não prova que o lockfile atual esteja incompleto. Sua instalação reproduzível ainda precisa ser verificada.

## 2. Pendências anteriores à migração

- P0: `apps/desktop/renderer/src/__tests__/history-observability-v23.test.tsx:35`: `exact` não pertence às opções de `getByRole`. Proposta: remover a opção e conservar nome acessível exato via regex ancorada se necessário.
- P0: `apps/desktop/renderer/src/ui/materialui/fonts/typography.ts:1`: importação de tipo por subcaminho de MUI não resolvida com moduleResolution Bundler. Usar exportação pública compatível ou inferir tipo de ThemeOptions; verificar via tsc. Não remover tipos à força.
- P1 separado: `apps/android/web/src/auth.ts:88`: `accessToken: string | undefined` incompatível com propriedade opcional sob `exactOptionalPropertyTypes`. Avaliar correção separada, sem alterar a semântica de autenticação.
- P1 separado: verificador histórico assume UTF-8 em todos JSON; resultado experimental tem BOM UTF-16 LE. Preservar original e hash; ajustar o escopo do verificador ou aceitar codificação explicitamente, sem reescrever evidência científica silenciosamente.
- P0: executar baseline limpa no Windows com lockfile local, registrar todos os resultados antes de migrar. Não utilizar `--force` nem `--legacy-peer-deps`.

## 3. Arquitetura preservada

`renderer/src/modules` → componentes React e hooks → `window.etd` → `electron/preload.ts` → IPC validado em `electron/main.ts`/`scientific-ipc.ts` → serviço FastAPI local e persistência. `packages/contracts` é compartilhado. `packages/ui-minimal/src/AdminPanel.tsx` atende desktop e Android; não introduzir dependência desktop nesse pacote. `App.tsx` mantém autenticação, role gate, navegação e polling. `useResource` rejeita respostas antigas e impede concorrência de consulta; preservar. Guardas AUTHENTICATED/OFFLINE_LIMITED, MASTER_ADMIN e MFA aal2 não são meramente elementos visuais. Não afrouxar CSP, sandbox, contextIsolation, webSecurity ou nodeIntegration. Não abrir acesso a rede do renderer. Recursos gráficos e fontes devem ser locais.

## 4. Inventário de rotas e destino

Caminhos relativos a `apps/desktop/renderer/src/`.

| Rota | Implementação atual | Fase / preservação |
|---|---|---|
| dashboard | modules/dashboard/DashboardPage.tsx | 06: métricas e links reais para detalhes |
| scan | modules/scans/ScanPage.tsx | 07: start/cancel/periódica/interfaces |
| networks | modules/networks/NetworkPage.tsx | 07: filtros, detalhes, BSSID mascarado |
| history | modules/history/HistoryPage.tsx | 07: histórico, evidências e navegação cruzada |
| observability | modules/observability/ObservabilityPage.tsx | 08/12: alertas, políticas, métricas, exportação |
| science | modules/scientificCollection/ScientificCollectionPage.tsx | 09/10: ambientes, AP autorizado, sessões, exportação íntegra |
| model | modules/model/ModelPage.tsx | 11: modelo, referência e bloqueios |
| diagnostics | modules/diagnostics/DiagnosticsPage.tsx | 12: estado runtime e interfaces |
| settings | modules/settings/SettingsPage.tsx | 12: tema, preferências, retenção e confirmação |
| security | modules/security/SecurityPage.tsx | 05/12: MFA e conta |
| admin | modules/security/SecurityPage.tsx (AdministrationPage) | 12: papéis, configurações, catálogo e auditoria |
| imports | modules/historicalImports/HistoricalImportsPage.tsx | 10/12: importação restrita, progresso, cancelamento, exportação |

`modules/authentication/AuthenticationPage.tsx` e `ui/templates/AuthTemplate` serão migrados na fase 05. `ui/*Page.tsx` são caminhos legados a conferir antes de remover. Não criar telas fictícias de treino, experimentos ou datasets: só apresentar recursos respaldados por contratos existentes; funcionalidades adicionais são escopo separado. `scientific-ipc.ts` contém `training_status: BLOCKED` e `normality_evidence: UNVERIFIED`.

## 5. Estrutura-alvo (proposta incremental)

```
apps/desktop/renderer/src/
  app/                 # AppProviders e routes existentes
  modules/             # módulos atuais preservados
  shared/              # hooks, utils, constantes existentes
  ui/
    assets/brand/      # SVGs oficiais e recursos locais
    tokens/           # cores, tipografia, dimensões e movimento
    primitives/       # Button, Input, Select, Dialog, Tooltip etc.
    components/       # wrappers de domínio existentes
    layoutComponents/ # Sidebar, Topbar e estrutura
    templates/        # AuthTemplate e DefaultTemplate
    materialui/       # temporário, até fase 13
  styles.css          # ponte legada temporária
  __tests__/          # regressão e testes novos
```

Tailwind 4 via plugin Vite, importações separadas de theme e utilities sem Preflight inicialmente; manter CssBaseline e regras existentes até migração concluída. Não rodar `shadcn apply`/init com sobrescrita automática. Adotar Radix e componentes copiados/customizados compatíveis com React 18 após conferir peer dependencies; não presumir compatibilidade de qualquer template novo. Alias `@/` deve ser configurado simultaneamente em Vite e tsconfig do renderer. Preservar `base: './'` e build `dist-renderer`. Usar fontes Geist empacotadas via dependência local, não CDN. Manter ECharts SVG e alternativa textual, adaptar `CountChart` para tokens em vez de `useTheme` MUI. Manter `DataTable` MUI X durante transição; avaliar TanStack Table na fase 13, sem reimplementar virtualização ou ordenação global indevidamente. Paginação atual é por servidor, `offset`/`limit`; ordenação e filtro por coluna do grid estão desativados. Ordenação global nova requer contrato explícito e fica fora do redesign se não existir.

Referências técnicas externas: https://tailwindcss.com/docs/preflight ; https://tailwindcss.com/docs/upgrade-guide ; https://ui.shadcn.com/docs/installation/vite ; https://ui.shadcn.com/docs/tailwind-v4 .

## 6. Mapa de componentes

| Atual | Alvo |
|---|---|
| LoadingState | loaders ETD, skeleton, progresso real quando disponível |
| Notice / StateTag | alert, status badge, texto e ícone; sem anomalia continua neutro |
| MetricCard / Section / PageHeader | cards e hierarquia visual |
| Labeled | Field, Label, mensagem associada |
| Pagination / DataTable | wrappers de tabela, sem mudar query server-side |
| CountChart | ECharts com tokens oficiais e unidades |
| Empty | vazio, erro, permissão e resultado zero distintos |
| TechnicalDetails / SignalStrength | detalhes técnicos acessíveis e RSSI em dBm |
| Sidebar / Topbar | navegação responsiva, tema e central de alertas |
| AuthTemplate / DefaultTemplate | marca oficial, shell, foco e skip link |

Alertas globais: reutilizar `observabilityAlerts`, `handleAlert`, `AlertPage`, estados NEW/ACKNOWLEDGED/DISMISSED. Não inventar contagem total se API não oferecer; distinguir contagem de página. Compartilhar consulta/invalidar após ação para evitar duplicar polling. Não buscar alertas antes de sessão local autorizada; falha não equivale a zero alertas. Preservar máscaras e dados sensíveis. Diálogos de confirmação não podem executar mutações ao abrir; foco retorna ao disparador. Não mudar as confirmações Android incidentalmente.

## 7. Plano de execução e gates

| Fase | Trabalho | Gate |
|---|---|---|
| 00 | Auditoria e baseline | Inventário concluído; pendências registradas |
| 01 | Baseline desktop, Tailwind Vite, alias, primitivas Radix compatíveis | tsc/build e UI legada sem regressão |
| 02 | Tokens, Geist, SVG, temas e ponte MUI | Claro/escuro/sistema, persistência, CSP offline |
| 03 | Componentes próprios | teclado, foco, disabled, loading, validação, redução de movimento |
| 04 | Shell responsivo e navbar | 12 rotas, role gate, skip link, janela mínima 640×440 |
| 05 | Login, MFA de conta e carregamento inicial | estados de auth, offline, logout, sem IPC local antes da identidade |
| 06 | Dashboard | métricas reais, navegação cruzada, vazio/erro |
| 07 | Scan, redes e histórico | cancelamento, filtros, paginação, máscara e evidências |
| 08 | Alertas/central | reconhecer/dispensar, sem duplicar polling |
| 09 | Ambientes e sessões | AP autorizado, início/encerramento, progresso |
| 10 | Exportações científicas e importações existentes | preservar integridade, sem sobrescrever e sem desbloquear treino |
| 11 | Modelos e avaliação disponível | estados inconclusivos, sem score inventado |
| 12 | Relatórios, diagnósticos, configurações e administração | exportação, MFA, permissões e confirmações |
| 13 | Remover MUI/Emotion e fontes antigas se não houver uso | zero imports ativos, tsc, Vitest, build; tabelas equivalentes |
| 14 | Validação integrada Windows/Electron | testes, hardware autorizado, temas, janela e release |

## 8. Protocolo de validação e entrega

Antes de alterar código, backup do projeto e dados locais com app encerrado. Usar workspace npm da raiz. Preservar chave de pseudonimização original e seus hashes, configurações privadas, banco, perfis, modelos e exportações. Não enviar dados reais, dependências instaladas ou credenciais nos ZIPs. Executar comandos da raiz no ambiente existente:

```powershell
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run test:ui
npm run build:desktop
npm run typecheck:android
npm run build:android:web
python -m pytest -q
npm run dev:desktop
```

Se houver instalação de dependências, resolver o lockfile com npm install sem opções forçadas; só usar npm ci depois de confirmar sincronização. Não apagar histórico real para teste. Testar 640×440, 930×650, 1280×720, 1440×900; temas claro, escuro, sistema; zoom 100/125/150%, teclado, foco visível, contraste AA, redução de movimento e offline. A janela mínima atual não será aumentada sem aprovação. Dados simulados somente em testes/demonstração identificada, nunca apresentados como evidências reais.

A partir da fase 01, ZIP acumulativo de código-fonte com manifesto de mudanças e, se útil, patch incremental. Este pacote da fase 00 é documental: nenhum arquivo da aplicação foi alterado, nenhuma dependência instalada no projeto do usuário, e nenhum build Windows realizado. Não é uma release de aplicação.
