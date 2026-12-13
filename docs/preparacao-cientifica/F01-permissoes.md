# F01 — Centralização das permissões

Base: F00; versão funcional preservada, sem alteração de banco, algoritmos ou dependências. Não houve coleta, treino, publicação ou autenticação real.

## Política desktop

`USER` e `MASTER_ADMIN` sem MFA (`aal1`) acessam varredura, redes, histórico, alertas, preferências e conta. O administrador sem MFA também pode abrir Administração para completar MFA, mas não pode executar operações privilegiadas. `MASTER_ADMIN` com `aal2` e sessão online pode acessar coleta científica, referências, detalhes do modelo, métricas avançadas, diagnósticos, relatórios e importações (estas ainda dependem da política global). Sessão offline não libera administração. Falha na consulta do papel retira acesso administrativo.

`routes.ts` contém a política de navegação. `electron/permissions.ts` e `etd_local_api/permissions.py` classificam as rotas HTTP privilegiadas. `backendRequest` solicita `local.authorize` no Supabase para cada operação restrita; a Edge Function usa as verificações existentes de identidade assinada, papel e AAL. O processo Electron assina uma autorização de uso único, 45 s de duração nominal, vinculada ao perfil, rota, método e SHA-256 do corpo. A API exige a chave de runtime e valida a autorização por meio do verificador existente de importações. Não há chaves de serviço no renderer. O verificador existente admite até 90 s de horizonte, mas o emissor usa 45 s. A API local não é uma fronteira contra um usuário com controle do SO/processo.

## Instalação / validação local

Extraia o ZIP acumulativo na raiz da versão F00. Não substitua os dados locais. Execute na raiz:

```powershell
.\.venv\Scripts\Activate.ps1
node scripts/check_permissions_f01.cjs
python -m pytest -q
npm run typecheck:desktop
```

Antes de testar as operações administrativas reais, implante a Edge Function `infra/supabase/functions/etd-admin/index.ts` no projeto Supabase correto, preservando a configuração JWT e o esquema existente. Se o CLI estiver instalado e autenticado, na raiz do projeto:

```powershell
supabase functions deploy etd-admin --workdir infra --project-ref SEU_PROJECT_REF
```

Não é necessário criar migration ou alterar credenciais nesta fase. A versão antiga da Edge Function não reconhece `local.authorize`; nesse caso o novo desktop bloqueia as operações científicas. Testes automatizados locais não exigem implantação. A validação Google e MFA real será feita nas fases F06/F07.

## Resultados

- Pytest: 126 aprovados, 4 ignorados (Supabase real), 0 falhas. 17 novos casos de segurança.
- 20 asserções de política TypeScript executadas em Node; typecheck desktop, contratos e Android aprovados.
- Estrutura e lockfile aprovados. Dependências JS recuperadas do ZIP original; binários nativos são Windows, por isso Vitest/build Electron não foram executados neste Linux.
- Testes de integração anteriores de coleta/relatórios adaptados para autorizações sintéticas assinadas, sem bypass de produção.

## Limites e próximas fases

F01 protege as rotas administrativas já existentes do desktop. Os contratos operacionais de observação/análise ainda carregam detalhes técnicos; sua simplificação é F02. A separação física dos dados científicos, proteção de expurgo, CLI de pesquisa e distribuição dos modelos são F04/F05. O Android continua com autorização remota preexistente; sua navegação e ponte nativa ainda não foram endurecidas nesta fase. Não afirmar segurança contra usuário com acesso ao sistema operacional nem validação de OAuth/Supabase real. Os arquivos F00 modificados intencionalmente não devem ser restaurados a partir do manifesto F00.
