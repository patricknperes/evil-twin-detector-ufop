# R13.1 — motor híbrido observacional de evidências (edição acadêmica)

## Escopo e segurança

Atualização da R12.09. Não há publicação ou aprovação científica do R10; preserva seus seis artefatos, scaler, características, limiar, grants administrativos e limites de autorização de APs. O SVM conserva execução explícita/monitoramento periódico experimental anterior; a consulta automática da R13 é somente leitura. Não se conecta a redes, não modifica referência, não cria alerta oficial e não retreina. Nenhum conjunto científico lacrado é aberto.

### Dados e limites da comparação

- A avaliação de proteção continua usando protocolo, autenticação e cifra observados; não autentica o AP.
- Contexto no backend SQLite do perfil atual, por SSID exato, mesmo adaptador/plataforma e varredura concluída. Considera todos os registros pertinentes ao SSID na varredura, inclusive fora da página. Limite de 512 observações por SSID/varredura; se excedido, contexto incompleto ou inconclusivo. Exclui cache, atualidade desconhecida, flags de qualidade, BSSID inválido, registros fora da janela da varredura e observações ambíguas do BSSID alvo. Contagens de pares são por BSSID distinto, não por registro; pares duplicados contam como identificadores vistos, mas não geram conflito de configuração.
- Histórico de até 12 varreduras anteriores concluídas em até 24h anteriores à varredura selecionada (não ao instante da consulta); nunca usa registros posteriores. Compara protocolo, autenticação, cifra e perfil técnico nos campos comparáveis. A recorrência usa pelo menos 3 varreduras distintas incluindo a atual; limiar operacional heurístico, não calibrado cientificamente. Não identifica se o mesmo segundo AP causou todas as divergências entre pares. Para referência vigente, conta divergências anteriores do mesmo SSID/BSSID após sua aprovação; não utiliza referência revogada.
- O RSSI histórico é descritivo: mediana, desvio absoluto mediano (MAD, em dB) e diferença atual, com pelo menos cinco varreduras anteriores comparáveis na mesma frequência. Não gera indicação isoladamente.
- Metadados adicionais opcionais `r13_radio_signature` (`r13-radio-v1`): resumo SHA-256 de máscara limitada de capacidades anunciadas, conjunto ordenado de taxas e presença de IEs HT/VHT/HE/EHT; PMF anunciado a partir das capacidades RSN quando disponíveis. Não guarda payload bruto de IE. Beacon interval já existia; ausência/má-formação não se transforma em divergência. Comparação do digest apenas com mesma frequência e versão de esquema, contra histórico, não contra uma identidade criptograficamente verificada. Beacon/PMF são evidências separadas. Mudanças podem ser legítimas e campos anunciados podem ser imitados. Mantida a versão do coletor de atributos de treinamento; a extensão possui versão própria. Dados anteriores não recebem metadados retroativos.
- A integração é por regras explícitas, não por probabilidades ou votos supostamente independentes. Estado inconclusivo para dados de baixa qualidade; proteção inadequada, diferenças observadas, divergência cadastral/recorrente, possível ameaça para divergência de BSSID recorrente mais diferença de configuração entre pares ou proteção inadequada, indicação experimental, compatibilidade cadastral ou legitimidade não verificada. O parecer mais relevante não elimina a evidência detalhada de outros mecanismos. Não chama rede de segura nem confirma ataque.

## Interface e exportação

Redes, Varreduras e Detalhes mostram contexto observacional automaticamente. Na conta administrativa com grants válidos, a seleção nova consulta o R10 já registrado e a referência vigente; botões permitem atualização e execução explícita do SVM em AP autorizado. Em usuário comum não há consulta administrativa, execução de SVM, score nem exportação administrativa. A comparação cadastral verifica BSSID/protocolo, não a identidade física. A tela de referências orienta consultar inventário/configuração de fonte independente; a declaração do operador não é prova dessa verificação.

Exportar nova consulta R13 (JSON): IDs da página (até 20) enviados ao backend autorizado, nova consulta após diálogo, versão e timestamp, contexto, configuração observada, revisão da referência e resultado R10 quando existente. Não grava parecer automaticamente nem exporta a captura exata anterior; guarde o JSON privado. Sem mudanças de banco/migrações.

## Testes e reprodução

`test_r13.ps1 -ModelDirectory <modelo>` executa fixture do candidato, regressões Python e testes do parser/contexto/permissões, cenários artificiais com ablação funcional, TypeScript, Vitest e build desktop. O JSON de cenários e o transcript ficam ao lado do projeto. Casos artificiais medem comportamento lógico, não sensibilidade a ataques. As métricas externas do R10 anteriores continuam negativas; não usar os cenários para produzir acurácia de ataque. Avaliação independente rotulada em nível de AP, calibração do motor, fingerprint ancorado a inventário e autenticação por certificado são trabalhos futuros.

### Aceite em Windows

1. Iniciar pelo script `start_r10.ps1` com candidato original. Confirmar serviço e MFA administrativo.
2. Executar varredura manual em ambiente autorizado; abrir Redes e Detalhes. Verificar proteção e contexto sem referência; redes com mesmo nome não são automaticamente ataques.
3. Conferir AP autorizado e referência cadastrada. Consultar evidências, carregar o candidato e executar inferência explícita ou monitoramento periódico existente. Ausência de resultado não significa ausência de anomalia.
4. Realizar novas varreduras no mesmo adaptador sem manipular redes de terceiros. Verificar contagens e histórico comparável; pelo menos cinco varreduras anteriores para estatística RSSI. Não exigir que um ataque apareça.
5. Exportar JSON administrativo, conferir versão e datas; revogar referência de teste apenas se autorizado e atualizar a consulta; não confundir revisão atual com resultado antigo. Verificar conta comum sem acesso ao SVM e à exportação privada.
6. Desativar monitoramentos e salvar configuração. Registrar evidências com identificadores mascarados.
7. Gerar instalador `ETD-R13-Academico-0.1.0-x64.exe` em ambiente que autorize a execução dos binários, com autoteste congelado e smoke HTTP. `-BuildInstaller` ativa o empacotamento; `-AllowUnsigned` permite pacote sem assinatura apenas em ambiente autorizado. Não desabilita nem contorna Smart App Control. A assinatura confiável ainda é necessária para distribuição protegida. Instalação, aceite e hashes da versão gerada devem ser confirmados no Windows.

## O que não foi implementado

Autenticação criptográfica 802.1X, inventário independente automatizado, fingerprint ancorado em referência aprovada (o fingerprint desta versão é histórico), novos modelos ou calibração científica, persistência automática do parecer R13, captura de tráfego e múltiplos sensores. Nenhum desses recursos é necessário para reproduzir os testes funcionais do pacote.
