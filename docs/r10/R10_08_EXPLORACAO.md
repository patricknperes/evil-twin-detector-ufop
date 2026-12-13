# R10.08 — Comparação exploratória com declaração do pesquisador

Escopo: exclusivamente desenvolvimento exploratório, não revisão independente.
O PDF assinado em 05/12/2026 foi inspecionado: integridade da assinatura válida;
emissor do certificado não autenticado neste ambiente. O CLI vincula os bytes
do PDF pelo SHA-256, não valida cadeias de certificados nem concede aprovação.

- O fluxo R09 e o CLI revisado `scripts/r10_compare.py` não foram alterados.
- O novo CLI fixa os hashes do PDF, registros, relatório de qualidade, manifesto
  preliminar, lacres antigo e novo, registros antigos e plano preliminar.
- Recalcula o particionamento A, verifica o mapa físico declarado, conserva os
  127 registros reservados e usa os mecanismos de bloqueio de ambos os datasets.
- Usa o mapa record_digest → experimental_session_digest em quality.json, com
  cobertura integral e verificação de que nenhuma sessão atravessa conjuntos.
  O jitter opera apenas no treinamento, por sessão experimental, AP, BSSID,
  ambiente, canal e frequência, com os mesmos limites de RSSI da R10.04.
- Ajusta o scaler apenas em observações reais de treino e compara os dois
  algoritmos com multiplicadores de 1 a 4; a calibração usa validação real.
- O resultado não seleciona candidato, não cria artefatos de implantação,
  não pontua dados reservados e não mede detecção de ataques.
- O campo de taxa de alertas é descritivo da calibração em redes declaradas
  normais, não uma estimativa independente de falsos positivos.
- O protocolo B permanece fora do fluxo exploratório.

Instale na raiz do projeto (R10.01–R10.07 já instaladas), sobrescrevendo apenas
os dois módulos de comparação/aumento de dados. Execute:

```powershell
python -m unittest discover -s tests/scientific -p "test_r10*.py" -v
```

Para executar a comparação, use `python scripts/r10_explore.py --help`.
Aponte os parâmetros para os artefatos originais, sem recalcular ou editar
os hashes fornecidos. A opção `--exploratory-only` é obrigatória.
Não remover recibos ou locks de acesso aos conjuntos de teste. Em caso de
bloqueio, investigar o motivo, sem apagar os arquivos de governança.
