# R19 — Consolidação experimental (não aprovada para operação)

## Objetivo e escopo

Disponibilizar no perfil administrativo do desktop uma demonstração reprodutível da Random Forest R18 congelada e uma análise retrospectiva limitada a registros autorizados do histórico local. Não alterar o SVM R10, a calibração R15, o motor de decisão R15, as permissões, o coletor, o banco ou as partições protegidas. Nenhuma nova inferência operacional, conexão, ataque ou coleta é iniciada pela R19. O painel é separado do parecer R15. A autorização para ativação operacional permanece falsa.

## Reprodutibilidade

O pacote contém o modelo R18 em JSON, cujo SHA-256 a71237f1dfdd7fc8cc5b7d825726767a498fb70bf7dd3a86005b6d38d3a05085 corresponde ao relatório R18 recebido. O CSV R12 tem 5758 medições, SHA-256 f005d412e51fd06af3688cd8118f4b2859b9fceedc9a1d539f563b9e3afdb916; DOI registrado no leitor R12 10.3390/fi18100539. São quatro sensores correlacionados de um experimento; os rótulos designam períodos de ataque, não identidade do AP. São reconstituídas as referências dos primeiros 158 registros, e os atributos são calculados cronologicamente sem rótulos na inferência. O conjunto final compreende períodos 50–97 (2900 medições). O escore da floresta é calculado como média das folhas das 128 árvores, com a mesma conversão float32 das features da implementação sklearn. O limiar estrito > 0,5 é preservado. Não há retreinamento.

O replay calcula efetivamente os escores no renderer e verifica todas as quatro matrizes contra o relatório R18. Por medição: TP 754, TN 2100, FP 41, FN 5. Por período com ao menos um aviso: TP 24, TN 15, FP 9, FN 0. Três avisos consecutivos por sensor com reset em lacunas >30 s (diagnóstico pós-hoc): por medição TP 560, TN 2118, FP 23, FN 199; por período TP 24, TN 22, FP 2, FN 0. Fronteiras dos períodos usadas apenas para métricas retrospectivas. Não representam validação independente.

## Replay do histórico local

A partir da tela administrativa de detalhes de uma observação, o operador confirma que AP, origem da referência, monitor, posição e condições da coleta foram verificados. Consulta somente leitura pela rota de evidências já existente, até 21 registros da consulta de detalhes, incluindo o selecionado; em lotes de até 20 IDs. Exclui outros SSIDs/BSSIDs, interfaces, plataformas, versões de coletor, frequências, observações futuras e registros anteriores a 24 h. Para todos os registros do sufixo cronológico, exige qualidade comparável R13, estado candidato disponível ou autorizado pela consulta existente, referência cadastral MATCH com mesma identidade/versão de referência, e ausência de cache e flags de qualidade. Rejeita scans duplicados. Interrompe a sequência em registro inválido ou lacuna superior a 300 s. A referência é construída com os primeiros cinco registros do sufixo; os seguintes são avaliados em ordem. Não é uma nova referência persistida; a fonte é o histórico persistente já existente, com limite de 20 registros anteriores retornados. O resultado fica apenas no painel até nova consulta/saída. A confirmação do operador é indispensável, pois um cadastro MATCH não autentica fisicamente um AP. Não insere resultados em análises ou alertas do sistema. A RF continua não aprovada para uso operacional.

## Limitações verificadas no relatório R18

- R10 desenvolvimento: 47 avisos em 134 de 262 registros declarados normais elegíveis (35,07%).
- R10 validação: 0 avisos em 14 de 72 elegíveis; 58 não avaliados. Não é demonstração de taxa zero geral de falsos positivos.
- R14 (30 s): nenhum dos 15 representantes positivos de Evil Twin tinha histórico adequado. Rogue AP: 13 dos 27 positivos elegíveis; nenhum sinalizado pela RF. Não generalizou.
- R12: boa separação dentro de um experimento já conhecido, não teste cego. Dispositivo, ambiente, cadência e significado da referência diferem entre R12 e dados locais. Não afirmar que o modelo identifica AP malicioso com 99,34% de sensibilidade em geral.

## Aceite manual

1. Abrir Modelos com perfil administrativo. Executar 'Reproduzir avaliação R18 / R19'. Conferir as quatro matrizes reproduzidas e os 48 períodos. Capturar evidência da tela sem identificadores pessoais.
2. Para o replay local, usar somente AP próprio/autorizado com referência vigente conferida independentemente. Não registrar rede desconhecida como confiável. Manter monitor e ambiente fixos; realizar pelo menos seis coletas completas sem cache, em até cinco minutos de intervalo (idealmente 30–60 s). Selecionar a observação mais recente e confirmar as condições. Conferir contagem de registros e escore. Se faltarem dados, o resultado correto é não avaliado. Não usar ataques em redes de terceiros.
3. Repetir em rede autorizada e em outra sessão. Não confundir ausência de indício estatístico com legitimidade. Perfil comum não exibe painel R19.
4. Não instalar como detector cientificamente aprovado. O instalador final depende de validação e assinatura confiável, não de desativar proteções do Windows.
