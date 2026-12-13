# Preparação científica — Fase 00

Base: ZIP enviado, Redesign v1.0 F14, manifesto 0.1.0. Esta fase é independente da numeração histórica. 461 arquivos originais congelados por SHA-256; nenhum arquivo original alterado. A versão completa contém código-fonte sem dependências, caches e builds (preservados no ZIP original). A atualização parcial contém apenas os novos registros e o verificador. Não substitui backup do banco, configurações privadas ou exportações.

## Evidência executada

Linux, Python 3.13.5, Node 22.16.0, npm 10.9.2. Pytest: 109 passaram, 4 ignorados (Supabase de teste/MFA), 0 falhas. Smoke HTTP/SQLite descartável: health/scans/runtime 200, ausência de chave 401, schema 0006_scientific_collection; modelo e adaptador indisponíveis no ambiente de teste. Estrutura, schemas, check de dependências do redesign, TypeScript dos contratos e gate estático final F14: aprovados. Lockfile coincide com manifests e não tem entradas legadas verificadas; isso corrige o diagnóstico histórico do README, não prova que instalação/build funcionam. O checker estático histórico F06 exige head 0003_desktop_ui, mas o atual é 0006_scientific_collection: falha de expectativa histórica, não evidência de migração quebrada. F02/F05 inicialmente falharam ao importar research; passaram com PYTHONPATH contendo a raiz e os dois pacotes Python. F06 repetido com o mesmo ajuste chegou à divergência de head. Não foram corrigidos scripts antigos nesta fase.

## Achados para F01 e seguintes

| Prioridade | Achado | Evidência | Ação |
| --- | --- | --- | --- |
| P0 | Coleta científica exposta a usuário comum | apps/desktop/renderer/src/app/routes.ts; App.tsx; electron/main.ts (etd:science-*); services/local-api/app/etd_local_api/scientific_collection.py | RBAC em React, IPC e API; testes negativos |
| P0 | Limpeza de histórico não exclui explicitamente scans científicos | services/local-api/app/etd_local_api/ui.py, purge_history | proteger registros científicos e testar retenção |
| P1 | Modelo, métricas e diagnósticos no menu comum | routes.ts; App.tsx | dividir superfícies de monitoramento e laboratório |
| P1 | Distribuição e autorização dos artefatos científicos | scripts/ml_cli.py, model_release_cli.py; perfis locais em electron/main.ts | aprovação, publicação, integridade e isolamento; manter inferência separada |
| P1 | Supabase/Google/MFA reais pendentes | electron/auth.ts; testes Supabase ignorados | validar em projeto e contas de teste |
| P1 | Android precisa de política consistente | apps/android/web/src/App.tsx | validar paridade de autorização |
| P2 | Verificações antigas divergentes | scripts/check_phase06_static.py e importação research | modernizar gates sem falsificar resultados |

## Reproduzir no Windows

1. Encerre ETD e processo npm. Faça backup integral do repositório e do userData do Electron (incluindo profiles, SQLite/WAL/SHM, exportações e modelos). O caminho efetivo usa app.getPath('userData'); não presuma pasta fixa. Preserve configuração privada e chave ORIGINAL ETD_DATASET_PSEUDONYM_KEY em armazenamento seguro. Nunca mostre valores, tokens ou dados brutos.
2. Aplique a atualização parcial na raiz existente, sem substituir arquivos originais. Execute `python scripts/verify_science_baseline_f00.py`. Se houver divergências, pare e confira; não sobrescreva automaticamente o trabalho local. A versão completa é alternativa para uma pasta nova, sem dados privados; sua execução ainda pode compartilhar userData, portanto use perfil de teste.
3. Com ambiente Python existente, execute `node scripts/check-redesign-dependencies.cjs` e `python -m pytest -q` (sem credenciais remotas de teste). Para a cópia limpa, crie venv e instale `python -m pip install -e ".[science]" pytest pytest-asyncio httpx` e `npm ci --no-audit --no-fund` somente após o check do lockfile passar. Se falhar, não force instalação nem atualize lockfile sem registrar.
4. Execute `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\validate-redesign-windows.ps1` (script original, interrompe na primeira falha). Ele verifica dependências, estrutura, schemas, pytest, smoke, typechecks, Vitest, Tailwind e builds; não faz login ou scan real. Se algum check falhar, registre o comando e erro sanitizado.
5. Windows/Electron real, scanner, Supabase/Google/MFA, Android e builds não foram executados nesta auditoria Linux. Os testes de modelos com fixtures são de software, não evidência científica. Nenhum treinamento oficial, coleta real ou ativação foi feito. Use `docs/redesign/ETD_Roteiro_Validacao_Windows.md` para testes manuais, sempre com perfil descartável para ações destrutivas. Não inicie a coleta definitiva antes de fechar RBAC e validar o sistema.

## Estado

Congelamento: concluído. Validação automatizada parcial: aprovada nos gates atuais executados, com ressalva histórica F06. Validação integrada: pendente. Próxima etapa: F01 — centralização das permissões.
