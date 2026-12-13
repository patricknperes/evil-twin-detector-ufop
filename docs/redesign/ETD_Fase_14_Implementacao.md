# Fase 14 — Consolidação final do redesign

**Versão:** ETD Redesign v1.0 / candidata à validação no Windows. Base Fase 13, v23.17. Todas as fases de redesign implementadas no código; validação integrada de produção pendente. As fases históricas do produto continuam distintas das fases de redesign.

## Alterações

- `App.tsx`: consulta de identidade sem sobreposição; operações de autenticação serializadas em relação à consulta em andamento, invalidação de respostas antigas, splash durante logout, reinicialização do shell por identidade e modo de sessão. Importações só montam com papel MASTER_ADMIN online e aal2; Administração permanece disponível ao MASTER_ADMIN para cumprir MFA, com ações restritas pelo componente e backend. O renderer não substitui a autorização real do IPC/Supabase. Fluxos externos de callback e autorização real ainda precisam de teste.
- `AuthSplash.tsx`: mensagem específica de encerramento de sessão, sem tempo artificial.
- `apps/android/web/src/auth.ts`: omite propriedade opcional `accessToken` quando ausente; corrige `exactOptionalPropertyTypes` sem modificar os contratos nem o código nativo. Build e dispositivo físico pendentes.
- `scripts/check_phase09_static.py`: atualiza as asserções de autorização da interface antiga para os novos gates explícitos, mantendo as asserções de RLS, IPC, papéis e AAL no serviço.
- `redesign-integration.test.tsx`: quatro regressões de isolamento da conta, transição offline, bloqueio aal2 e logout concorrente.
- `scripts/check-redesign-dependencies.cjs`: gate somente leitura para divergências de manifests/lockfile e entradas de dependências antigas. `scripts/validate-redesign-windows.ps1`: roteiro de verificações automatizadas, sem instalar nem excluir dados. PowerShell não executado neste ambiente.
- README único atualizado e documentação de aceite. Nenhuma nova dependência; sem mudanças em Electron main/preload, backend, contratos, código Android nativo, componentes administrativos compartilhados, algoritmos, scripts científicos ou dados.

## Evidência obtida nesta fase

| Verificação | Resultado |
|---|---|
| Pytest completo (Linux, Python 3.13.5) | 109 aprovados, 4 ignorados, 0 falhas, 11,48 s; ignorados: Supabase externo |
| Smoke HTTP real com banco temporário | health 200; acesso sem credencial 401; scans e runtime 200; SQLite 0006_scientific_collection; modelo e scanner indisponíveis |
| Estrutura, schemas e gate histórico acumulado 01–14 | Aprovados |
| TypeScript contratos, Electron, Android web | Aprovados com compilador da árvore de dependências disponível |
| TypeScript renderer | Bloqueado por dois módulos ausentes: tailwind-merge e @radix-ui/react-separator; sem outros diagnósticos na execução |
| Tailwind | Compilação real: 32 utilitários + variante dark, sem Preflight; compilador local disponível |
| Testes UI isolados | 143 execuções aprovadas em oito lotes (incluem regressões repetidas; não são 143 casos únicos nem suíte Vitest oficial). Quatro novos casos de integração visual aprovados. React/Testing Library/jsdom, adaptador de testes, IPC simulado, módulos ausentes adaptados temporariamente. Um ensaio adicional redundante não iniciou por falta de suporte a import CSS ?raw no adaptador; os casos de acessibilidade foram executados no lote 13. Dois novos testes inicialmente exigiam contagem rígida apesar de alteração do intervalo de atualização pelo mock; ajustado o fixture para manter intervalo estável e reexecutados com sucesso. |
| Chromium (App e provedor reais, chamadas simuladas) | 12 rotas × 4 tamanhos (1440×900, 930×650, 640×440, 390×844): 48 combinações sem overflow horizontal global; troca de tema e logout passaram; sem erros JavaScript capturados. Não é Vite/Electron, usa carregador de módulos temporário, ECharts UMD e fontes alternativas. |
| npm | Online EAI_AGAIN e offline ENOTCACHED (Geist); lockfile original preservado, 14 divergências diretas e 26 entradas legadas; check novo bloqueia corretamente |
| Vitest oficial e Vite build | Tentativas bloqueadas pelo binário Rollup Linux ausente; árvore de dependências original é Windows; novas dependências também ausentes |
| Windows/Electron, Android físico, Supabase, coleta real | Pendentes |

Não foram executadas operações remotas administrativas reais, exclusão de histórico real, importação/exportação de dados reais, treino, aprovação ou ativação de modelos. O smoke não comprova detecção de ataques. Não foi gerado instalador/APK. Não foram medidos tempos de desempenho em hardware, bundle final, fonte Geist efetivamente renderizada nem zoom Windows. O lockfile do ZIP completo é histórico e precisa de `npm install`; o incremental não contém lockfile. Não utilizar npm ci antes da sincronização. A limpeza da Fase 13 é mantida, com verificação de hash e backup; não remove registros científicos.

## Instalação e aceite

Consulte `ETD_Roteiro_Validacao_Windows.md`. Preferir o ZIP de atualização em instalação existente após backup integral, dry-run e limpeza. O ZIP completo já não inclui os 43 arquivos legados; usar uma pasta separada para checagem estrutural limpa. A versão ainda não possui validação de produção. Não alterar os registros históricos `config/phaseNN-state.json` para sugerir aprovações científicas não realizadas.
