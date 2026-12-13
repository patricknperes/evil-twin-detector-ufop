# R11.05.01 — Acompanhamento de referências confiáveis

Escopo: consulta administrativa automática, somente leitura, da varredura concluída mais recente iniciada após ativação, no adaptador selecionado e no perfil local. O painel usa a varredura periódica já existente (intervalo mínimo de 120 segundos) ou uma nova varredura manual; não inicia coleta por conta própria. A atualização ocorre a cada 15 segundos enquanto a página Varreduras estiver aberta. Ao trocar de adaptador, navegar para outra página, perder privilégios ou receber erro de consulta, o acompanhamento encerra. A coleta periódica possui controle independente e pode continuar quando o painel é fechado.

A API usa a revisão vigente no momento da consulta; referências revogadas não reativam revisões antigas. As contagens incluem todas as observações da varredura, incluindo sem referência e contexto insuficiente. São exibidas no máximo 20 divergências com motivos e identificador da revisão, sem BSSIDs brutos. O painel não representa um histórico persistido, não armazena alertas e não garante processar todas as varreduras intermediárias. Divergência não comprova ataque; correspondência não comprova legitimidade.

A rota /api/v1/references/monitor/latest utiliza a autorização administrativa existente (capacidade models; grant assinado a cada consulta). Sem autorização não há resultado. O painel não acessa o modelo, não aciona inferência e não altera aprovação científica ou política de publicação. O candidato R10 continua restrito à análise manual administrativa. Não há migração de banco ou alteração dos artefatos científicos. A futura automação do candidato exige decisão de escopo, autorização e controles próprios; a produção oficial continua bloqueada.

## Aceite

1. Aplicar com o script de verificação, com a aplicação fechada. Rodar scripts/test_r11_05_01.ps1.
2. Iniciar scripts/start_r10.ps1 com o caminho original do candidato. Entrar como administrador e abrir Varreduras.
3. Selecionar adaptador com referência vigente. Ativar acompanhamento e conferir que nenhum dado antigo é apresentado. Iniciar uma nova varredura manual; verificar contagens, hora e origem manual.
4. Ativar varredura periódica, intervalo de 120 s ou maior, salvar. Manter a página aberta até concluir nova varredura e confirmar origem periódica e novo ID. Não é necessário produzir um ataque real: os testes sintéticos cobrem divergência.
5. Desativar acompanhamento; conferir que as contagens desaparecem. Desativar varredura periódica separadamente e salvar se não desejar continuar coletando. Confirmar que a inferência manual permanece disponível e não houve novos alertas oficiais gerados pelo painel.

## Evidências da preparação

Na reconstrução a partir dos pacotes fornecidos, passaram 24 testes Python direcionados e 6 subtestes (referências R11.03/R11.04, monitor R11.05.01 e candidato R10), além da política Electron e da transpilação sintática de seis arquivos TypeScript/TSX. Não houve execução de testes de interface nem typecheck integral: dependências npm não estavam disponíveis no cache local. O aceite automatizado completo e a validação prática dependem do computador Windows. Não houve novo treinamento nem acesso a conjuntos lacrados para pontuação.
