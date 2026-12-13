# F08-R06 — Roteiro de validação acumulada no Windows

Escopo: ETD desktop, código-fonte de desenvolvimento, R03–R06 sobre R02 (`1e169a6fb1838d76dea1db3a14462da3e149f97b`). Esta etapa qualifica a implementação e prepara a próxima campanha; não aprova normalidade, não treina nem ativa modelo real. Não é uma nova distribuição NSIS nem uma qualificação Android nativa.

## 1. Preparação e preservação

Feche o ETD de desenvolvimento e o instalado, incluindo o backend. Não execute as duas versões simultaneamente. No PowerShell, na raiz do projeto, com `.venv` ativado:

```powershell
git status --short
git log -1 --oneline
python --version
node --version
npm.cmd --version
```

Para aplicar o acumulativo diretamente, o HEAD deve ser `1e169a6` e a árvore limpa. Se já aplicou algum ZIP incremental, não descarte alterações pessoais: confira a situação antes de continuar. Não reinstale o projeto, não apague o SQLite, não gere outra chave e não execute migrations de downgrade.

Antes de abrir a versão nova, faça backup local dos perfis, das exportações, dos recibos de avaliação e da chave DPAPI original. Exemplo para as pastas de desenvolvimento e instalação usadas anteriormente (confira se são as pastas ativas). Mantenha a cópia privada, fora do repositório:

```powershell
$backup = Join-Path $env:LOCALAPPDATA ("ETD-Backups\pre-f08-r06-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $backup -ErrorAction Stop | Out-Null
foreach ($name in @('Electron', 'Evil Twin Detector')) {
    $src = Join-Path $env:APPDATA $name
    if (Test-Path -LiteralPath $src) {
        robocopy $src (Join-Path $backup $name) /E /COPY:DAT /DCOPY:DAT /XJ /R:1 /W:1 /NFL /NDL /NP
        if ($LASTEXITCODE -ge 8) { throw "Falha no backup de $name" }
        # Conferencia de conteudo, sem publicar caminhos individuais nem dados.
        $files = @(Get-ChildItem -LiteralPath $src -File -Recurse -Force)
        foreach ($file in $files) {
            $relative = $file.FullName.Substring($src.Length).TrimStart('\')
            $copy = Join-Path (Join-Path $backup $name) $relative
            if (!(Test-Path -LiteralPath $copy -PathType Leaf)) { throw "Arquivo ausente no backup" }
            if ((Get-FileHash -LiteralPath $file.FullName).Hash -ne (Get-FileHash -LiteralPath $copy).Hash) { throw "Hash do backup diferente" }
        }
        Write-Host "Backup verificado: $name ($($files.Count) arquivos)"
    }
}
$keyFile = Join-Path $env:LOCALAPPDATA 'ETD-Secrets\pseudonym-f07.xml'
if (!(Test-Path -LiteralPath $keyFile)) { throw 'Localize a chave original antes de prosseguir' }
$keyCopy = Join-Path $backup 'pseudonym-f07.xml'
Copy-Item -LiteralPath $keyFile -Destination $keyCopy -ErrorAction Stop
if ((Get-FileHash -LiteralPath $keyFile).Hash -ne (Get-FileHash -LiteralPath $keyCopy).Hash) { throw 'Backup da chave divergente' }
Write-Host 'Backup da chave original verificado (sem exibir seu valor).'
```

Se o backup falhar, pare. A migração 0007 preserva sessões anteriores como `LEGACY_UNCLASSIFIED`; se for necessário retornar à R02 após usar a R06, restaure o backup de dados com o aplicativo fechado em vez de abrir uma base migrada com o código anterior. Não sobrescreva dados de coleta novos sem preservá-los primeiro.

## 2. Aplicar a atualização — escolha apenas um caminho

**Recomendado:** baixe `ETD_F08_R03_R06_Acumulativo.zip`, salve em Downloads. Aplique na raiz do projeto R02:

```powershell
$zip = Join-Path $env:USERPROFILE 'Downloads\ETD_F08_R03_R06_Acumulativo.zip'
Get-FileHash -LiteralPath $zip -Algorithm SHA256
Expand-Archive -LiteralPath $zip -DestinationPath (Get-Location).Path -Force
git status --short
git diff --stat
```

Compare o hash do ZIP com `ETD_F08_R06_Integridade.json` entregue junto aos pacotes. Alternativa: R03, R04, R05 e R06 incrementais, nessa ordem. Não aplique o R06 incremental sozinho sobre R02. Não é necessário aplicar o acumulativo e os incrementais ao mesmo tempo.

Revise os arquivos novos e modificados. Não copie logs, bancos, chaves, ZIPs ou dados científicos para dentro do repositório. Não faça commit ainda.

## 3. Validação automatizada única

O script não instala dependências, não faz login, não captura RF e não cria um release. O smoke HTTP inicia um backend temporário em loopback com banco descartável. As credenciais `ETD_TEST_*` e segredos locais são retirados do ambiente dos subprocessos. Os cinco testes remotos do Supabase serão ignorados; o teste de symlink também pode ser ignorado no Windows sem essa permissão. Outros skips bloqueiam a validação. Os testes de ML usam fixtures sintéticas em diretórios temporários.

Com o ambiente virtual e as dependências Node já instaladas:

```powershell
$evidence = Join-Path $env:LOCALAPPDATA ("ETD-Backups\f08-r06-validation-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
python scripts/validate_science_f08.py --output-dir "$evidence"
Write-Host "ExitCode: $LASTEXITCODE"
Get-Content (Join-Path $evidence 'summary.json')
```

O validador executa: imports científicos, `pip check`, versões Node/npm, estrutura, schemas compartilhados e da API, toda a suíte pytest (JUnit XML), smoke HTTP, TypeScript dos contratos, desktop typecheck/Vitest/build e Android web typecheck/Vitest/build, `git diff --check HEAD`, inventário SHA-256 dos arquivos de código antes/depois. A saída `SOFTWARE_CHECKS_PASSED_MANUAL_REVIEW_REQUIRED` indica apenas aprovação dos comandos executados. Se falhar, consulte `summary.json` e o log do passo indicado; não faça commit nem avance para a campanha. As pastas de evidência são novas a cada execução, sem sobrescrita.

Dependências ausentes devem ser tratadas conforme `pyproject.toml` e `package-lock.json`; não atualize versões indiscriminadamente. Caso o `npm` não esteja pronto, revise a instalação existente antes de executar novamente. Os builds web não qualificam o APK nem o instalador Windows. O relatório registra skips, mas a autorização Supabase e as permissões devem ser verificadas manualmente em ambiente apropriado.

Envie somente o resumo e o log da falha, se houver, revisando informações sensíveis antes do envio. Mantenha os relatórios completos localmente.

## 4. Versionamento após aprovação do software

Depois da revisão do relatório automatizado, confira a lista de arquivos do pacote e `git status --short`. Se **somente** os arquivos esperados da atualização estiverem modificados/novos, pode adicionar os arquivos da raiz, revisar o staged diff e registrar um commit consolidado. Se houver qualquer arquivo pessoal, adicione somente os caminhos listados no inventário do pacote.

```powershell
git status --short
git add -A
git diff --cached --check
git diff --cached --stat
# Se nao houver erros e todos os arquivos forem da atualizacao:
git commit -m "feat(science): complete F08 R03-R06 research workflow and qualification"
git status --short
git log -1 --oneline
```

O Git precisa ficar limpo. Preserve o hash completo do commit. Faça a próxima etapa iniciando um **novo processo de desenvolvimento** a partir desse checkout, sem editar código durante a coleta. O commit é uma versão candidata para qualificação, não prova de eficácia.

## 5. Validação manual e piloto novo (após commit)

Antes de iniciar, confirme o hardware (modelo do notebook, adaptador Intel Wi-Fi 6 AX203 se ainda for o usado, driver, Windows, versão do coletor v23), Wi-Fi e permissão de localização, energia estável e ausência de suspensão durante o piloto. Registre as versões e condições, sem incluir identificadores brutos em material público. Use somente um AP de sua propriedade ou com autorização explícita, e não conecte/perturbe dispositivos de terceiros. Não use dados do piloto F07 como piloto de qualificação R06.

Carregue a chave DPAPI original no mesmo PowerShell (não imprima a chave, nem a digite no histórico, nem a envie ao chat). O exemplo aceita os dois formatos seguros comuns do `Export-Clixml`. Se a leitura não funcionar, recupere a forma original de carregar a chave em vez de criar outra:

```powershell
$keyFile = Join-Path $env:LOCALAPPDATA 'ETD-Secrets\pseudonym-f07.xml'
$secret = Import-Clixml -LiteralPath $keyFile
if ($secret -is [System.Security.SecureString]) {
    $env:ETD_DATASET_PSEUDONYM_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
} elseif ($secret -is [System.Management.Automation.PSCredential]) {
    $env:ETD_DATASET_PSEUDONYM_KEY = $secret.GetNetworkCredential().Password
} else { throw 'Formato inesperado da chave; recupere a rotina original' }
if ($env:ETD_DATASET_PSEUDONYM_KEY -notmatch '^[0-9a-fA-F]{64}$') { throw 'Chave original em formato invalido' }
Remove-Variable secret
$env:ETD_PYTHON = (Resolve-Path '.venv\Scripts\python.exe').Path
npm.cmd run dev:desktop
```

Confirme a autenticação e o acesso MASTER com MFA; usuário comum não deve ver laboratório/coleta privada. Verifique que a migração está em `0007_session_purpose` e que sessões antigas estão preservadas; não as reclassifique. Confira que não há modelo real ativado e que a análise sem modelo continua inconclusiva. Faça uma varredura manual em ambiente autorizado, verifique resultados e a ausência de erros. A varredura manual não é parte do piloto.

Na tela Coleta científica, crie um ambiente novo exclusivo para qualificação (`PILOTO_F08_R06`), cadastre o AP alvo autorizado com SSID/BSSID exatos e registre as condições físicas. Desligue a coleta periódica antes de iniciar a sessão. Selecione a finalidade **Piloto**, meta de 10 varreduras, intervalo de 120 s e adaptador documentado. Inicie a sessão, depois clique em Ativar coleta periódica. Não altere AP, interface, intervalo ou posição durante o piloto. A meta não encerra a coleta automaticamente. Assim que completar a décima varredura, desative a coleta periódica, aguarde zero pendentes, confira as contagens e encerre como FINISHED. Não elimine falhas ou excedentes; preserve-os para auditoria. Caso haja desvios, qualifique uma nova sessão após investigar; não renomeie a anterior.

Exporte JSONL privado pela interface e confira o SHA-256 e HMAC no comprovante. Copie **o ID pseudônimo de exportação**, não o ID interno de cadastro, e anote o caminho do JSONL. O diretório `scientific-exports` é o pai do diretório que contém `observations.jsonl`. A sessão piloto deve ficar excluída da montagem normal e controlada. Teste a seleção vazia e a seleção do piloto na preparação de dataset (devem ser recusadas). Não crie aprovações artificiais.

Feche o aplicativo normalmente e confira a árvore Git limpa. No terminal que possui a chave carregada (se necessário, carregue-a novamente com a rotina acima):

```powershell
$root = Read-Host 'Caminho da pasta scientific-exports do perfil'
$sid = Read-Host 'ID pseudonimo de 64 caracteres da exportacao piloto'
$receipt = Join-Path $env:LOCALAPPDATA ("ETD-Backups\f08-r06-pilot-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.json')
python scripts/qualify_scientific_pilot.py --exports-root "$root" --session "$sid" --output "$receipt"
Write-Host "ExitCode: $LASTEXITCODE"
Remove-Item Env:ETD_DATASET_PSEUDONYM_KEY -ErrorAction SilentlyContinue
Remove-Item Env:ETD_PYTHON -ErrorAction SilentlyContinue
```

O auditor exige exportação autenticada com finalidade PILOT, versão v23, commit limpo esperado, um AP/SSID/BSSID/adaptador e plataforma Windows, 10 scans exatos, parâmetros 120 s, evidência temporal consistente, contagens corretas e cobertura técnica de ao menos 90%. A janela de 119–150 s entre solicitações é uma tolerância de qualificação **proposta**, não um requisito regulamentar nem garantia de cadência de rádio; divergências exigem revisão. As evidências Windows não exportam o relógio monotônico; o auditor verifica a ordenação temporal registrada, não prova autenticidade do AP nem da medição. `TECHNICAL_CHECKS_PASSED_REVIEW_REQUIRED` não libera treinamento nem campanha. `BLOCKED_TECHNICAL_CHECKS` exige investigar os checks falhos. Preserve o recibo, mesmo se bloqueado. Não altere metadados para obter aprovação.

## 6. Revisão antes da campanha

Registre manualmente: inventário de equipamentos/driver/SO, checkout/versão, backup íntegro, autorização de coleta, estabilidade e permissões, migração, isolamento de perfis, MFA e ausência de promoção indevida. Documente todos os desvios e os seis possíveis skips. Verifique novamente a exclusão de pilotos e legados. A decisão humana de encerrar R06 exige evidências dessas verificações e do piloto; não há selo automático de qualidade científica.

O protocolo científico deve ser aprovado antes da campanha. Proposta de planejamento anterior: 10 ambientes fisicamente independentes × 3 sessões × 10 observações-alvo (300 planejadas, não 300 unidades independentes). Separação por componentes: 1/5/2/2 grupos para referência/treino/validação/teste normal; conjunto controlado independente, rotulado por revisor autorizado, separado de todos os dados normais. São metas propostas e dependem de viabilidade, autorização, independência física, revisão de tamanho de amostra e cobertura; não fixe números a posteriori para obter resultados melhores. A separação com somente dois grupos de teste normal limita a generalização. Não iniciar a campanha se ainda houver pendências de protocolo ou equipamento. Não iniciar treinamento antes da revisão de dados e congelamento de protocolo.

A campanha normal deve usar `NORMAL_CAMPAIGN`; o laboratório controlado, `CONTROLLED_LAB`, sem instruções de ataque contra redes de terceiros. Nenhum rótulo de ataque é inferido da finalidade. O One-Class SVM é primário e o Isolation Forest comparador de desenvolvimento; P95 é calibração, não resultado. Cobertura, falsos alertas, recall e AUC serão calculados posteriormente nos conjuntos apropriados. A proteção dos holdouts é lógica/local: preserve todos os arquivos e recibos; não copie ou apague para repetir a avaliação. A inferência Android nativa ainda não está qualificada para schema 1.1.0.
