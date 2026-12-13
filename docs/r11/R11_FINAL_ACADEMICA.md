# ETD R11 - Pacote consolidado de fechamento acadêmico (candidato)

## Base e finalidade

Base: ETD_R11_Fonte_Atual_20261205_165320.zip, 537 arquivos conferidos. O patch substitui apenas arquivos listados no manifesto. Não contém banco de dados, chaves, datasets, evidências privadas ou artefatos treinados. Não modifica o candidato R10, os limiares, o treinamento ou os lacres. As verificações usam apenas dados artificiais e diretórios temporários, exceto a verificação local expressamente solicitada do candidato original (somente um vetor artificial para inferência).

O alvo é Windows x64, para avaliação acadêmica privada. O modelo permanece `0.2.0-candidate`, EXPLORATORY, `scientific_approved=false`, `production_approved=false`. Não há liberação oficial, avaliação independente de ataques ou abertura de conjuntos protegidos. Linux e Android não integram este pacote de aceite.

## Entregas

- R11.05: fila de varreduras periódicas concluídas durante o acompanhamento ativo, em ordem de conclusão, uma por consulta; reaproveitamento de resultados; encerramento explícito ao sair/trocar adaptador com lease de contingência; acesso ao histórico pela varredura; exportação administrativa JSON de nova consulta das referências vigentes (não é histórico automático ou laudo).
- R11.06: melhorias de acesso aos resultados, indicação da edição acadêmica, menus compatíveis com seu escopo, tela de APs autorizados separada da coleta científica bloqueada no instalador.
- R11.07: rotas administrativas com autorização existente e MFA; somente APs declarados; no pacote acadêmico o backend aceita exclusivamente os artefatos embutidos e conferidos pelos hashes originais. A edição não libera treinamento, publicação, modo automático legado ou o histórico experimental para usuários comuns.
- R11.08: ordenação e deduplicação do processamento, encerramento de consultas, tentativa limitada de limpeza de diretório temporário após término do processo. Não constitui benchmark ou garantia de captura de ciclos fora da sessão ativa.
- R11.09: opção explícita de build Windows acadêmico; staging de apenas seis arquivos do candidato; checagem numérica em um vetor artificial no Python fonte e no backend congelado; smoke HTTP no backend congelado; inventário do instalador. A publicação oficial segue o fluxo separado anterior.
- R11.10: script único de regressões e build, com transcrição privada e interrupção em caso de falha. Aceite manual do instalador ainda obrigatório.

## Aplicação no Windows

Feche o ETD e mantenha uma cópia privada do projeto e dos dados do perfil, incluindo configuração local e registros de pesquisa. Na raiz do projeto com .venv ativa:

```powershell
$zip = Join-Path $HOME 'Downloads\ETD_R11_Consolidado_Academico.zip'
$kit = Join-Path $HOME 'Downloads\ETD_R11_Consolidado_Academico'
Expand-Archive -LiteralPath $zip -DestinationPath $kit -Force -ErrorAction Stop
python "$kit\apply_r11_consolidado.py" --project "$PWD"
if ($LASTEXITCODE -ne 0) { throw 'Patch nao aplicado' }
Unblock-File -LiteralPath '.\scripts\finalizar_r11.ps1'
$modelPath = Join-Path $HOME 'Documents\UFOP\TCC\Experimentos_ETD\R10_Modelo_Candidato_20261205_131949'
.\scripts\finalizar_r11.ps1 -ModelDirectory "$modelPath" -BuildInstaller -AllowUnsigned
```

Use `-AllowUnsigned` apenas para avaliação privada sem certificado de assinatura; não desative mecanismos de segurança do Windows. Se dispõe de certificado, configure-o pelo fluxo existente e omita `-AllowUnsigned`. O script usa o ambiente e dependências já instaladas, não altera dependências nem retreina. Se surgir `BASE_MISMATCH`, não force a aplicação. O patch salva arquivos anteriores fora da raiz, em diretório `ETD_R11_CONSOLIDADO_rollback_*`; não substitui backup de dados de perfil. Não reaplique um ZIP anterior.

Se todas as verificações passarem, a saída estará em `release-out\windows-academic`, incluindo executável, `release-manifest.json` e `academic-candidate-proof.json`. O relatório de validação fica na pasta acima da raiz do projeto. A geração não comprova instalação, assinatura ou uso real. Revise os logs antes de compartilhar. O build exige Windows x64, ambiente Python e bibliotecas com as versões exatas do candidato, PyInstaller, Node, lockfile e dependências npm existentes; downloads do Electron Builder podem ser necessários.

## Aceite final (uma sessão de testes)

Preferir uma instalação limpa em VM Windows. A identidade do aplicativo e o protocolo `eviltd` são os mesmos do produto; não instalar sobre um perfil de pesquisa sem backup. Configure somente a URL e a chave publicável do Supabase pelo fluxo existente (`scripts/configure_desktop_public.py`), no userData correto da instalação; nunca use ou envie service_role, senha, token ou chave privada. Não testar no mesmo perfil de dados que contém sessões científicas ativas.

1. Instalar, abrir e confirmar que a interface indica edição acadêmica experimental e que o serviço local funciona. Verificar login real, MFA, logout e login novamente.
2. Entrar como administrador AAL2. Na edição limpa, cadastrar ambiente e AP(s) efetivamente autorizados na tela APs autorizados. Aprovar referência verificada separadamente, em Modelos. Não autorizar BSSIDs desconhecidos só para remover uma divergência.
3. Carregar o candidato em Modelos: versão 0.2.0-candidate, limiar 3.4316514739359705, três características. Modelo oficial deve permanecer indisponível.
4. Realizar varredura manual, comparar referência e analisar AP autorizado. Verificar indício/ausência de indício sem interpretar como veredito de segurança.
5. Ativar os dois painéis, confirmar inferência periódica experimental e salvar intervalo 120 s. Aguardar dois ciclos. Conferir IDs, resultados registrados e reaproveitamento; acessar os resultados da varredura e exportar JSON cadastral quando necessário.
6. Desativar os painéis e a coleta periódica (Salvar). Conferir interrupção após sair da página, troca de adaptador, descarregamento do modelo, logout e perda de autorização. Reiniciar e verificar persistência do histórico experimental no mesmo perfil.
7. Entrar com usuário comum: não deve ver controles do candidato, detalhes experimentais R10, gerenciamento de APs ou opções administrativas. Verificar autenticação/isolamento sem compartilhar credenciais.
8. Confirmar que treinamento, publicação do candidato, alertas oficiais do candidato e exportação de sessões científicas estão bloqueados no instalador acadêmico. Revisar configuração do Windows, assinatura do instalador e desinstalação em ambiente descartável.
9. Guardar hashes, relatório da execução, capturas anonimizadas e backup privado. Não chamar a versão de detector cientificamente validado.

## Limitações remanescentes

O monitoramento continua dependente da página aberta e da autorização administrativa online. A fila não garante processamento de varreduras após expiração/suspensão da sessão; não é um serviço de segundo plano independente. A comparação cadastral é leitura atual e pode ser exportada, mas não mantém um log cadastral persistente por ciclo. Histórico do SVM usa o banco existente. Não há novo alerta oficial, nem aprovação científica. Não foram validados Supabase remoto, desempenho real Windows, instalação limpa ou assinatura neste ambiente. A suíte TypeScript completa/Vitest não foi executada aqui porque node_modules não foi exportado; a verificação sintática e a política Electron foram realizadas. O Python completo não terminou no limite de execução local; os testes direcionados são registrados separadamente. A validação Windows e o aceite manual não podem ser substituídos pelos testes artificiais.
