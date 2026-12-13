# R10.12 — Seleção do candidato de engenharia

**Data:** 05/12/2026. **Classificação:** exploratória, não aprovada cientificamente.

## Auditoria dos resultados

Fonte: R10_Estabilidade_20261205_130258.json; SHA-256: `23bdd7aac2b9761e0599ce0ab5f5125240ebe327871d17d5f16b0c54878323b2`. O hash da comparação anterior foi conferido e coincide com o registrado neste relatório. Foram verificadas as 600 linhas (25 pares × 3 sementes × 4 multiplicadores × 2 algoritmos), ausência de duplicatas nas condições, contagens por grupo, taxas de alertas e recomputação dos resumos, incluindo medianas e desvio-padrão por semente. A auditoria é de consistência documental, não uma repetição de treinamento nem uma revisão independente da normalidade.

Conjunto de desenvolvimento: 439 registros, 392 elegíveis; seis componentes, com 22 sessões experimentais de desenvolvimento. Cinco pares foram inviáveis porque G03 tem somente 18 observações elegíveis para calibração (mínimo: 20); G03 permaneceu como grupo de avaliação. Os 127 registros em quarentena não foram pontuados segundo o relatório.

## Comparação agrupada

| Algoritmo | Multiplicador | Taxa macro de alertas | Desvio médio por semente (p.p.) | Mediana ajuste (ms) | Máximo por execução |
|---|---:|---:|---:|---:|---:|
| OneClassSVM | 1x | 19.5654% | 0.0000 | 0.7378 | 61.11% |
| OneClassSVM | 2x | 19.5320% | 0.0000 | 1.1602 | 61.11% |
| OneClassSVM | 3x | 19.7964% | 0.0000 | 1.7459 | 61.11% |
| OneClassSVM | 4x | 20.0837% | 0.0000 | 2.6162 | 61.11% |
| IsolationForest | 1x | 20.6890% | 3.5805 | 212.2065 | 61.11% |
| IsolationForest | 2x | 23.0201% | 5.7956 | 209.7915 | 98.54% |
| IsolationForest | 3x | 20.7371% | 7.5356 | 216.6667 | 100.00% |
| IsolationForest | 4x | 25.3451% | 7.8028 | 215.5696 | 100.00% |

## Decisão

Selecionar One-Class SVM 1x como candidato preliminar de engenharia, com kernel RBF, gamma scale, nu 0,05, RSSI/canal/frequência e padronização do treino real. A melhor taxa macro descritiva foi a do SVM 2x (19,5320%), contra 19,5654% do 1x: diferença de apenas 0,0333 ponto percentual, sem evidência de superioridade estatística. O 1x evita dados sintéticos e tem menor mediana de ajuste. O desvio nulo entre sementes na taxa de alertas não comprova estabilidade a mudanças de ambiente.

Por grupo, o SVM 1x apresentou 5,40%; 11,21%; 61,11%; 0,18%; 15,38%; 24,11%, respectivamente. O resultado de G03 é uma limitação de generalização importante. A taxa macro é calculada com pesos iguais por grupo, não interpretada como taxa global de falsos positivos. Não utilizar o modelo para afirmar que uma rede é segura ou que um ataque foi confirmado. Não há dados rotulados de ataque nesta avaliação.

## Próxima fase

R10.13: reproduzir o ajuste do candidato no particionamento A original (262 observações reais de treino, 58 de referência, 72 de calibração elegíveis), conferir reprodução do limiar, criar artefato experimental com proveniência e testar integração local isolada. Não mudar o limiar com base na reserva. A integração não substitui validação independente nem permite lançamento cientificamente certificado.

Vinculação: SHA-256 de candidate.local.json: `0840682b397cb1c003d704d4457172fa037e2059ff7c749955c3ca3502a54ab9`.
