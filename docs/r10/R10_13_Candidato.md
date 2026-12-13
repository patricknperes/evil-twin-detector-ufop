# ETD R10.13 — congelamento do candidato exploratório

A R10.12 selecionou OneClassSVM RBF (gamma=scale, nu=0.05), 1x real, sem aumento artificial.
O script r10_candidate.py verifica os hashes dos relatórios R10.09 e R10.11, do candidato
R10.12, declaração e conjunto original, reconstrói o protocolo A e preserva os dois lacres.
Não avalia nenhum registro reservado e não modifica a política de detecção R09.

Resultados esperados: 58 referência, 262 treino real, 72 calibração, 127 em quarentena;
limiar P95 higher próximo de 3.4316514739359705, 1 alerta em 72 registros declarados normais,
4 empates no limiar. A regra é estritamente score > threshold. O resultado não mede recall,
precisão, F1 ou detecção de ataques. A seleção foi exploratória e não pré-registrada.
O ajuste só usa os 262 registros elegíveis de treinamento. A calibração não é teste final.
As versões da biblioteca de treino devem coincidir com o relatório anterior.

O diretório novo recebe:
- one_class_svm.joblib e scaler.joblib (serialização local; não carregue arquivos desconhecidos);
- thresholds.json, metrics.json, metadata.json, inventory.json (hash e tamanho de cada arquivo).

Este formato é candidato R10 e NÃO é o pacote aceito pelo carregador fixo R09. A integração
experimental futura precisa de inventário explicitamente fixado, testes de inferência e
controle administrativo. Não substituir os arquivos R09 nem ativar como proteção oficial.
Nenhuma aprovação independente é gerada. Os 127 registros reservados não são avaliados.
O código trava em divergências de hashes, dependências, calibração ou paridade de inferência.
O ajuste local e o envio da saída JSON de resumo são o próximo passo; não é necessário enviar
os arquivos joblib nesta etapa. Testes unitários de bancada usam uma fixture artificial.

Testes: python -m unittest discover -s tests/scientific -p "test_r10*.py" -v
