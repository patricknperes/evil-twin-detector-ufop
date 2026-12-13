# R15 — Indicação híbrida de risco (candidato acadêmico)

## Objetivo

Fornecer indicação de possíveis riscos e justificativas ao usuário sem prometer detectar todos os ataques nem certificar uma rede como segura. A R15 é uma camada do renderer sobre as regras R13.01. O coletor Windows, a correlação no backend, o One-Class SVM, seu escalonador, o resultado oficial, o limiar original e as regras R13 permanecem inalterados. Não há novas dependências, migrações ou permissões.

## Política de atenção

O segundo limiar usa P90 (método higher) da distribuição dos escores das 72 observações elegíveis da partição original de validação R10, declaradas normais pelo operador. O limiar original P95 = 3.4316514739359705 é reproduzido antes da calibração. A regra é estrita: score > limiar. A taxa empírica de alertas na calibração P90 deve ser <= 10%; não é uma estimativa de falsos positivos em produção. O script verifica os hashes exatos dos registros, do plano de desenvolvimento e dos dois manifestos lacrados. Nenhum dos 127 registros protegidos é extraído como feature nem pontuado. Sem artefatos completos, ou sem limiar distinto, a faixa adicional fica desativada. Não se escolhe limiar pela R14. A calibração é exploratória e reutiliza uma partição de desenvolvimento; requer validação futura independente.

## Indicações

- Identidade: divergência cadastral e persistência. BSSID diferente isoladamente não prova imitação.
- Configuração e histórico: proteção fraca, diferenças com referência ou pares do mesmo SSID, mudanças e perfil anunciado. São reunidas na mesma família, não somadas como evidências independentes.
- Rádio: resultado SVM congelado, faixa adicional e variação histórica de RSSI. O RSSI descritivo exige ao menos cinco amostras comparáveis e desvio absoluto >= max(15 dB, 6*MAD). É somente contexto, não promove o parecer por si só. O SVM e RSSI não são sinais independentes.
- A suspeita de imitação exige divergência de BSSID em referência aprovada e evidência de configuração em contexto completo. É uma indicação, não identificação do atacante. Proteção legada sozinha resulta em atenção à configuração, não Evil Twin.
- Contexto de qualidade insuficiente permanece inconclusivo. Ausência de alertas não comprova legitimidade.

O perfil comum recebe o parecer observacional que já tinha permissão de consultar. A faixa SVM aparece apenas com a evidência experimental administrativa autorizada e consentida da R13.01. Não há liberação automática de scores nem mudança de autorização. A exportação de evidências R13 permanece R13; o replay científico gera relatório R15 separado.

## Validação

`test_r15.ps1` verifica a política e o candidato original, executa cenários sintéticos, reavalia as 115 observações AP/janela do relatório original R14 (SHA-256 fixado), executa as regressões R13.01, TypeScript, Vitest e build desktop. As janelas de 120 s e 30 s não são independentes. Os rótulos só entram na contabilização após as decisões; a regra de elegibilidade e a comparação pareada são preservadas. A saída mantém as janelas mistas fora das métricas principais e inclui a análise por quadro representativo. O replay reutiliza entradas reconstruídas da R14, não é nova validação independente. `-ReproduceCaptures` opcional reproduz R14 dos PCAPs e exige igualdade de hash com o relatório original antes da comparação. Não há mudança de limiar com base nesse resultado.

A opção `-BuildInstaller` usa o fluxo acadêmico de build original, com novo nome R15, e requer certificado confiável configurado. Não desabilite proteções do Windows. Build e aceite do instalador ainda devem ser realizados na máquina Windows. A política compilada faz parte do renderer; se recalibrar, reconstruir o aplicativo.
