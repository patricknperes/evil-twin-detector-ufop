# ETD Redesign v1.0 — Roteiro de validação no Windows

**Status:** candidata à validação integrada, não release de produção. Base v23.17 + Fases 00–14 do redesign. O código científico, contratos, IPC, banco e administração compartilhada foram preservados. Os testes reais no Windows, Supabase e adaptador Wi-Fi ainda são necessários.

## 0. Antes de atualizar

1. Encerre a aplicação e o processo iniciado pelo npm no terminal original (Ctrl+C). Feche editores que escrevam arquivos. Faça backup integral do repositório e, com todos os processos encerrados, do diretório `userData` do Electron, inclusive `profiles`, SQLite, arquivos WAL/SHM se presentes, exportações e configuração pública. O processo principal usa `app.getPath('userData')/profiles/<accountId>`; não presuma um caminho fixo nem mova perfis entre contas. Preserve também `.venv`, `.env` local, modelos e a chave ORIGINAL `ETD_DATASET_PSEUDONYM_KEY` em armazenamento seguro. Não imprima, compartilhe ou recrie a chave. Não envie dados reais, JWTs, senhas, QR/TOTP ou chaves para depuração.
2. Prefira conferir o ZIP completo em uma pasta nova, sem dados privados, antes de atualizar a instalação de trabalho. A execução do desktop nessa pasta ainda pode usar o mesmo `userData` se a identidade do aplicativo for a mesma: faça backup e use uma conta/perfil de teste separado para ações destrutivas. O ZIP completo não contém dados privados nem dependências instaladas. Para manter sua instalação atual, use o ZIP de atualização, que contém os arquivos na raiz, sem lockfile.
3. Abra PowerShell na raiz que contém `package.json`. Requisitos: Node >=22, npm >=10, Python >=3.11 com as versões científicas suportadas pelo `pyproject.toml`, conexão ao npm e ao índice Python. Não use `--force` nem `--legacy-peer-deps`.

## 1. Aplicar a atualização acumulativa (somente instalação existente)

Extraia `ETD_Redesign_Fase_14_Atualizacao.zip` sobre a raiz, após backup. Depois execute:

```powershell
node scripts/cleanup-redesign-legacy.cjs --dry-run
```

Se houver conflito SHA-256 ou link, pare e revise os arquivos. Se o dry-run terminar com sucesso, execute:

```powershell
node scripts/cleanup-redesign-legacy.cjs --apply
```

A limpeza remove somente os 43 caminhos autorizados da fundação antiga, se presentes e conhecidos por hash. Cria backup verificado em pasta irmã `.etd-redesign-backup-*`. Não é necessário executar no ZIP completo limpo. O script não apaga dependências, banco, modelos nem dados.

## 2. Preparar ambiente

```powershell
node --version
npm.cmd --version
python --version
```

Se já tem `.venv`, use o interpretador existente. Se não existe, crie-o com Python compatível com `pyproject.toml` (Python 3.13 x64 foi usado nos testes Linux):

```powershell
python -m venv .venv
$py = (Resolve-Path .venv\Scripts\python.exe).Path
& $py -m pip install -e '.[science]' pytest pytest-asyncio httpx
```

Para o ambiente já existente, defina `$py` igualmente e instale as dependências somente se necessário. Configure o processo Electron para usar o interpretador escolhido:

```powershell
$py = (Resolve-Path .venv\Scripts\python.exe).Path
$env:ETD_PYTHON = $py
npm.cmd install --no-audit --no-fund
node scripts/check-redesign-dependencies.cjs
npm.cmd ls @mui/material @mui/x-data-grid @emotion/react @emotion/styled
```

O `npm install` é obrigatório: o lockfile do ZIP completo é a base histórica não sincronizada; o incremental não o substitui. O verificador deve informar sincronização e nenhuma entrada legada. `npm ls` pode retornar código diferente de zero ao não encontrar os pacotes; inspecione a saída (esperado: árvore vazia). Só use `npm ci` depois de sincronizar e validar o lockfile. Caso haja falha, pare e envie apenas mensagem de erro sem credenciais. Não apague a instalação anterior para resolver erros de rede.

## 3. Validação automatizada

Execute um comando por vez e pare em qualquer erro. Para o pacote completo limpo (sem dados privados), o verificador histórico da Fase 14 original também pode ser executado com `& $py scripts/check_phase14_static.py`; esse gate histórico exige a árvore livre de artefatos privados e não deve ser usado como motivo para apagar seus dados em um repositório de trabalho. A verificação de estrutura pode falhar se houver bancos/arquivos sensíveis dentro do repositório; use a cópia limpa.

```powershell
& $py scripts/check_structure.py
& $py scripts/export_contract_schemas.py --check
& $py -m pytest -q
& $py scripts/phase15_smoke_local.py
npm.cmd run typecheck:contracts
npm.cmd run typecheck:desktop
npm.cmd --workspace @etd/desktop run check:tailwind
npm.cmd --workspace @etd/desktop run test:ui
npm.cmd run build:desktop
npm.cmd run typecheck:android
npm.cmd --workspace @etd/android run test:web
npm.cmd run build:android:web
```

Alternativa: `powershell -NoProfile -File scripts/validate-redesign-windows.ps1` (caso a política local permita). O script não instala, não limpa, não inicia Electron e interrompe no primeiro código de erro. Limpa temporariamente apenas as variáveis `ETD_TEST_*` específicas dos testes administrativos remotos, restaurando-as ao terminar. Se você executar Pytest manualmente, não configure JWTs de produção; os quatro testes remotos devem permanecer ignorados até configurar um tenant de testes. O smoke usa banco descartável e credencial aleatória. O script PowerShell foi preparado, mas não executado no Windows nesta entrega.

Resultados esperados em condições equivalentes: 109 Python aprovados, 4 ignorados (a contagem pode mudar por plataforma), smoke com HTTP 200/401 e migração 0006, compilação TypeScript completa, Tailwind sem Preflight, Vitest e builds sem erros. O número de casos Vitest não foi certificado aqui.

## 4. Inicialização real

No mesmo PowerShell com ambiente configurado, confirme as variáveis públicas existentes `ETD_SUPABASE_URL` e `ETD_SUPABASE_PUBLISHABLE_KEY` sem imprimir seus valores. Supabase deve estar configurado para confirmação de e-mail e redirect `eviltd://auth/callback`; use contas de teste. Não use `service_role` no desktop. Se precisar de exportação científica, confirme apenas a presença/formato da chave original:

```powershell
[bool]($env:ETD_DATASET_PSEUDONYM_KEY -match '^[0-9a-fA-F]{64}$')
npm.cmd run dev:desktop
```

Se o resultado da primeira linha for `False`, não gere outra chave para exportações existentes: recupere a original de seu armazenamento seguro. O comando de desenvolvimento executa Vite e Electron; aguarde login ou diagnóstico de configuração. Para verificar a vitrine sem iniciar o serviço, `npm.cmd --workspace @etd/desktop run dev:catalog` (porta 5174). Feche a aplicação e o terminal de desenvolvimento antes de iniciar uma segunda instância.

## 5. Matriz de aceite manual (preencha resultado OK/FALHA/BLOQUEADO)

| ID | Teste | Resultado esperado | Resultado |
|---|---|---|---|
| W01 | Splash e login | Transição após consulta, sem atraso artificial; configuração ausente/erro não permite acesso | |
| W02 | Login, cadastro, e-mail, recuperação, Google | Conta de teste; callback válido e erro controlado; senha nunca em logs | |
| W03 | Logout durante consulta e troca entre contas de teste | Login após logout, sem dados ou permissões da conta anterior | |
| W04 | Modo offline e expiração | Respeita janela de confiança e bloqueia operações remotas; sem prolongar sessão artificialmente | |
| W05 | Tema claro/escuro/sistema, persistência e Geist | Logos corretos, contraste, fonte empacotada, sem download externo durante uso | |
| W06 | Sidebar, Navbar e navegação | 12 rotas conforme permissões; menu lateral e notificações acessíveis por teclado | |
| W07 | 1440×900, 930×650, 640×440; zoom 100/125/150% | Sem overflow global; tabelas/modais com rolagem própria e foco recuperado | |
| W08 | Dashboard e diagnósticos | Totais coerentes com banco, zero ≠ indisponível, falhas independentes | |
| W09 | Varredura manual em rede autorizada | Seletor real, início explícito, resultado ou falha legítima, cancelamento | |
| W10 | Varredura periódica em ambiente autorizado | Intervalo permitido e configuração persistida; desativar ao terminar | |
| W11 | Redes e histórico | Filtros, paginação, datas UTC, RSSI ausente, detalhe, BSSID mascarado | |
| W12 | Alertas | Contador real, evidências, reconhecer/dispensar individualmente e atualização entre telas; não fabricar alerta se nenhum existir | |
| W13 | Coleta científica | Ambiente/AP autorizado, sessão piloto, coleta explícita, meta sem encerramento automático, confirmação para encerrar | |
| W14 | Exportação privada | Sessão elegível, chave original, JSONL e relatório, SHA-256/HMAC verificados; reabrir sem sobrescrever | |
| W15 | Modelo/referências | Metadados/limiar exatos; se não aprovado, inferência bloqueada; referência histórica não implica vigência | |
| W16 | Relatórios CSV/PDF | Exportação mascarada por padrão; sem máscara só com consentimento em destino autorizado | |
| W17 | Configurações e retenção | Persistência; teste de exclusão somente em perfil descartável com backup | |
| W18 | Conta e MFA | MFA real em tenant de teste; código incorreto rejeitado; sem expor QR/segredo | |
| W19 | Administração/importações | USER sem administração, MASTER_ADMIN sem aal2 não monta importações; aal2 com política habilitada; CSV/JSON de teste autorizados | |
| W20 | Android | Typecheck/test/build web; teste físico separado com JDK/SDK/Gradle, permissões, sessão e coleta autorizada | |

**Ciência:** não iniciar treinamento/avaliação definitiva sem dataset aprovado, normalidade revisada e grupos independentes. Não montar rede falsa nem gerar ataque para o aceite visual. Não tratar ausência de alerta como prova de segurança. A exportação privada não transforma sessão em dataset aprovado. Não alterar dados históricos. Para verificar uma exportação já existente, siga as opções e exigências de `scripts/verify_local_export.py --help` e o protocolo do projeto; nunca cole chaves no comando compartilhado.

## 6. Registro e rollback

Registre ID, resolução, tema, versão Node/Python, comando, código de saída e erro sanitizado. Não compartilhe BSSIDs completos, SSIDs pessoais, e-mails, JWTs, QR MFA, chaves, bancos ou registros brutos. Se ocorrer regressão, pare, feche o ETD e preserve a cópia e o backup; restaure os arquivos da versão anterior e seu lockfile compatível somente a partir do backup. Não rebaixe schema nem copie SQLite em execução. Ao terminar W01–W20, revise os bloqueios e os resultados científicos separadamente; só então considere uma release validada.
