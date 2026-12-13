# R10.14 — Integração experimental administrativa
A R10.13 reproduziu 58 referência, 262 treino real, 72 calibração, 1 alerta,
4 empates, 16 vetores de suporte, limiar 3.4316514739359705. 127 registros
reservados não avaliados. 1,39% é taxa de alertas na calibração, não medida
independente de desempenho ou eficácia de detectar ataques.

O modelo é selecionado explicitamente via ETD_R10_CANDIDATE_MODEL.
O carregador verifica o inventário e os cinco arquivos pelo SHA-256 registrado
na saída real da R10.13, antes de deserializar. Não aceita caminhos via HTTP.
Requer as versões exatas da execução que gerou o modelo. O modo é local,
desenvolvimento, apenas administrador, manual, APs autorizados; sem publicação
ou análise automática. O histórico administrativo mantém a versão por registro;
a API pública não retorna resultados R10. O carregador R09 e a publicação
R09 permanecem disponíveis quando o aplicativo é iniciado sem a variável R10.
Nenhum alerta oficial ou modelo de produção é alterado; os metadados originais,
os resultados de treinamento e os conjuntos lacrados permanecem inalterados.

Validação: scripts/test_r10_14.ps1. Depois de aprovar a suíte, iniciar:
scripts/start_r10.ps1 -ModelDirectory $modelPath
No perfil MASTER_ADMIN, em Modelos, carregar modelo experimental; em Varreduras,
selecionar varredura concluída e analisar observação autorizada ou varredura.
Não confundir indício de anomalia com confirmação de ataque ou ausência de alerta
com segurança de rede. O modelo R10 ainda não possui avaliação independente.
