# R11.04 — Comparação cadastral no fluxo de análise

Complementa a inferência manual R10, sem trocar o modelo nem publicar resultados
como oficiais. Não modifica o banco ou condiciona a autorização científica ao
cadastro de referência.

- A consulta usa apenas o identificador de uma observação de varredura concluída,
  sob autorização administrativa F01.
- Seleciona a referência vigente no contexto de plataforma, adaptador e SSID.
- Compara BSSID e segurança; registra na resposta a revisão consultada e o horário.
- Observação anterior à aprovação, ausência de identidade, cache ou qualidade
  não confirmada tornam a comparação inconclusiva. Sem referência, o resultado
  informa a ausência de cadastro.
- Não calcula score, não grava resultado, não treina, não pontua teste lacrado e
  não gera alertas. A inferência experimental existente continua separada e
  sujeita às autorizações anteriores.
- Correspondência não comprova autenticidade; divergência não confirma ataque.

## Validação

Extrair o patch na raiz da R11.03 validada, executar scripts/test_r11_04.ps1.
A suíte remota do Supabase permanece excluída. Em seguida iniciar com start_r10.ps1
e realizar nova varredura em ambiente autorizado. Selecionar uma observação após
a aprovação da revisão e clicar em Comparar com referência vigente. Consultar
o score experimental pelo comando existente, se autorizado. O resultado
cadastral é uma consulta pontual, não um parecer histórico ou um alerta.
