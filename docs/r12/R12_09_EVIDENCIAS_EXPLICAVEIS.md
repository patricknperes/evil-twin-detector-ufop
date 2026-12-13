# R12.09 - Evidencias explicaveis de seguranca Wi-Fi

Base requerida: R12.08a aplicada e validada. Alteracao de interface; nao altera o
coletor, o banco, as rotas IPC/HTTP, as permissoes, o treinamento ou o limiar R10.

- Mantem avaliacao deterministica de configuracao R12.08, sem classificar uma rede
  como segura ou legitima. Identidade nao verificada pela configuracao.
- Nas listas de Redes e Varreduras, compara somente observacoes exibidas da mesma
  varredura, mesmo adaptador e SSID exato, com BSSIDs distintos validos, cache
  explicitamente negativo e sem flags de qualidade. Conta BSSIDs distintos. Caso
  haja divergencia de campos reconhecidos, a apresenta; multiplos APs podem ser
  legitimos. Nao afirma cobertura de toda a varredura. Ausencia de sinal nao e
  conclusao negativa.
- Nos detalhes, compara o registro com o mais recente registro anterior elegivel
  entre os ate 20 outros registros retornados pelo backend para o mesmo SSID/BSSID.
  Exige mesmo adaptador e outra varredura; exclui registros posteriores. Compara
  apenas campos conhecidos. Historico nao e referencia de identidade confiavel.
- Recomenda verificar a origem da rede e evitar credenciais em caso de duvida.
- Evidencias administrativas mostram razoes cadastrais, score e limiar registrados,
  com datas. Nos detalhes ha acao explicita para inferencia R10 carregada (versao
  0.2.0-candidate), seguida da consulta de evidencias; o backend existente exige
  AP autorizado e varredura concluida. A acao pode atualizar o resultado registrado.
  Nao executa automaticamente ao abrir, nao divulga ao usuario comum, nao cria
  alertas oficiais. A inferencia periodica R11 continua disponivel separadamente.
- O modelo nao foi aprovado cientificamente: zero sensibilidade na avaliacao externa
  original de periodos de ataque. A ressalva nao equivale a aprovacao do detector.
  Nao ha percentual de seguranca ou probabilidade de ataque.

## Aceite no Windows

1. Aplicar o ZIP com o aplicativo fechado. O aplicador verifica SHA-256 dos arquivos
   normalizando CRLF e faz backup antes de substituir. Em BASE_MISMATCH nao forcar.
2. Executar scripts/test_r12_09.ps1 com -ModelDirectory. Verificar todas as etapas.
3. Iniciar pelo start_r10.ps1. Redes e Varreduras mostram configuracao e, quando
   existirem pares comparaveis na pagina, contexto de mesmo SSID. Abrir Detalhes
   para conferir historico e recomendacao. Nao e preciso provocar ataque.
4. Como administrador AAL2, carregar R10 em Modelos, abrir observacao de AP
   autorizado em varredura concluida, clicar Executar SVM experimental nesta
   observacao. Conferir score/limiar e resultado cadastral. Testar que AP nao
   autorizado nao recebe inferencia. Nao cadastrar AP de terceiros sem autorizacao.
5. Como usuario comum, conferir que avaliacao e contexto continuam disponiveis,
   mas nao aparece acao SVM nem evidencias administrativas.
6. BuildInstaller em ambiente Windows autorizado. O nome esperado e
   ETD-R12.09-Academico-0.1.0-x64.exe. O Smart App Control pode bloquear o backend
   nao assinado antes do autoteste. AllowUnsigned nao concede permissao de execucao;
   nao desabilitar protecoes. Testar a instalacao e o servico antes do aceite.

Verificacoes no ambiente de preparacao: compilacao TypeScript estrita dos dois
utilitarios isolados; 22 assertions em fixtures de contexto/protecao; transpile
sintatico de 11 arquivos TS/TSX; politica Electron; aplicacao do patch em copia.
Suite Vitest, TypeScript integrado e instalador Windows pendentes no computador
alvo. Nenhum dado cientifico protegido foi usado.
