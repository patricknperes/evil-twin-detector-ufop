# R11.05.02 — Inferência periódica experimental do candidato R10

## Escopo

Complementa R11.05.01 sem alterar seus resultados, o modelo congelado, os limiares, a base de treinamento ou os conjuntos lacrados. O novo painel de Varreduras é administrativo e de desenvolvimento. Não publica o modelo, não alimenta alertas oficiais nem disponibiliza o candidato para perfis comuns. O modo automático legado R10 continua bloqueado. Referência confiável e autorização para coleta científica são controles distintos.

O painel exige confirmação explícita e candidato carregado. A API inicia uma sessão em memória com horário do servidor, adaptador e token UUID. Cada consulta administrativa autenticada requer concessão assinada e válida. O servidor seleciona somente a varredura PERIODIC concluída mais recente iniciada após a ativação. Não inicia varreduras. É uma consulta periódica da página a cada 15 segundos, não um serviço autônomo em segundo plano: ciclos intermediários podem não ser consultados. Sessão expira após 60 segundos sem consulta; descarregar/recarregar o modelo a invalida. Desativar ou sair da página interrompe novas consultas; uma já em curso pode terminar. O logout/troca de conta segue o isolamento e encerramento do backend existentes. Não altera a configuração de coleta periódica.

Resultados são registrados no histórico experimental existente (chave observação + versão). O acompanhamento reutiliza resultados existentes, sem recalcular nem mudar o horário da análise anterior. O contador de novas análises é da consulta atual, portanto pode passar a zero na atualização seguinte. O contador de elegíveis distingue avaliações efetivamente pontuadas dos registros tecnicamente inelegíveis (cache, dados ausentes). APs não autorizados são ignorados. Nenhum novo treinamento ocorre. A ausência de indício não comprova segurança. O histórico não constitui avaliação independente; a origem manual/automática ainda não é registrada como coluna própria. Esta etapa não fornece histórico persistido de comparações cadastrais nem alertas experimentais próprios.

## Aplicação

Fechar ETD e manter .venv ativo. Extrair o kit em Downloads. Executar `python <kit>/apply_r11_05_02.py --project <raiz>`; o manifesto confere hashes SHA-256 com normalização CRLF. Em caso de BASE_MISMATCH não forçar. Arquivos substituídos são preservados em pasta de rollback ao lado do projeto. O script de validação `scripts/test_r11_05_02.ps1` mantém as seis verificações anteriores e não executa a suíte remota Supabase.

## Aceite prático

1. Iniciar ETD com start_r10.ps1 e o diretório congelado. Entrar como administrador. Carregar o modelo experimental em Modelos.
2. Em Varreduras, escolher o adaptador correto; com varredura periódica inicialmente desligada, confirmar o novo painel e ativar explicitamente a inferência. Confirmar que não analisa o histórico antigo.
3. Ativar e salvar varredura periódica em 120 segundos. Aguardar a conclusão e uma consulta do painel; observar contagens e ID da varredura. Não presumir que todo AP da varredura é autorizado.
4. Aguardar outra consulta para a mesma varredura: novas análises devem ser zero se nenhuma autorização mudou; resultados já registrados devem refletir os registros autorizados. Conferir histórico experimental pela varredura, versão e escore; verificar que não surgiram alertas oficiais atribuídos ao candidato.
5. Desativar inferência. Confirmar que a coleta periódica é independente, depois desativar e salvar também a coleta. Testar descarregamento do modelo e retorno à página; deve exigir nova ativação. Acompanhar revogação de sessão e permissões em etapa posterior.

## Evidências de engenharia neste ambiente

- 22 testes Python de integração direcionados aprovados (novos controles e regressões experimentais/cadastrais); 3 testes do carregador do candidato aprovados com fixtures artificiais.
- Política Electron aprovada e 8 arquivos TS/TSX transpilados sem erros sintáticos.
- A suite científica integral não foi coletada nesta cópia parcial: faltam r10_explore e research.training.augmentation (entre outras revisões não enviadas como fonte integral). Nenhum dataset lacrado ou artefato real foi utilizado.
- Dependências NPM locais não disponíveis; typecheck integral, Vitest, build, teste HTTP e validação prática Windows dependem da execução do pesquisador.
