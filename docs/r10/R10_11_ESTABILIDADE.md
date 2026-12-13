# R10.11 — Estabilidade e validação agrupada

Requer R10.08 instalada e o relatório R10.09 original, vinculado pelo SHA-256.
Não modifica código anterior, dados, lacres ou aprovações.

Usa somente o desenvolvimento do protocolo A (referência, treino e validação
anteriores, reparticionados para esta análise). Une componentes por ambiente,
identificador de varredura, AP, BSSID e sessão experimental real.
Em cada par ordenado de componentes distintos:
- um componente é reservado para avaliação exploratória;
- um é usado para calibração P95;
- os demais são usados para treinamento.
O scaler é ajustado exclusivamente no treino real. Data augmentation ocorre
exclusivamente no treino e mantém a sessão experimental real. Comparam-se
One-Class SVM e Isolation Forest, 1x–4x, com sementes 42, 123 e 2026.
O SVM 1x é determinístico; a semente varia o jitter e a aleatoriedade do IF.
Pares com menos de 30 observações de treino, 20 de calibração, 5 de avaliação
ou menos de duas características não constantes no treino são documentados
como inviáveis, sem ajuste de critérios para favorecer um resultado.
A taxa macro é a média dos alertas por componente de avaliação, primeiro
agregando as diferentes calibrações/sementes para cada componente.
Não são ensaios independentes; não calcula precisão, recall, F1 ou acurácia
de ataques. Não reivindica independência física nem aprovação científica.
O JSON registra cada execução, limiares, alertas, tempos, pares ignorados
e hashes de proveniência. Nenhum modelo publicável é criado.
O conjunto reservado de 127 registros não é pontuado, nem usado na seleção.
O relatório anterior e os arquivos originais são revalidados antes do treino.

Testes:
```powershell
python -m unittest discover -s tests/scientific -p "test_r10*.py" -v
```
Execute `python scripts/r10_stability.py --help` para os argumentos.
A execução real pode demorar alguns minutos; não interrompa nem remova locks
de governança. Em caso de erro, preserve o relatório e investigue a causa.
