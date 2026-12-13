# R20 — apresentação e consolidação acadêmica

Esta etapa é uma alteração de apresentação, não de detecção. O motor R15, a extração de atributos, o SVM R10, o limiar R15, a Random Forest R18, a reprodução R19, as permissões IPC, o armazenamento e as partições científicas permanecem intactos.

## Parecer da observação

- `COMPATIBLE`: Possível rede legítima — somente compatibilidade cadastral e proteção observada nos critérios já existentes da R15. Não autentica a origem.
- `INVESTIGATE` com `IDENTITY_AND_CONFIGURATION`: Possível Evil Twin — divergência de BSSID em relação à referência e diferenças técnicas, não prova de ataque.
- Outros `INVESTIGATE`: Divergências — investigar.
- `ATTENTION`: Indícios de risco — inclusive proteção fraca ou anomalia de rádio, sem alegação de imitação.
- `UNVERIFIED`: Rede não verificada.
- `INCONCLUSIVE`: Análise inconclusiva.

O painel usa a mesma resposta administrativa de evidências, sem outra chamada de inferência. Sem resposta compatível, utiliza somente dados observacionais, nunca apresenta compatibilidade cadastral presumida. A presença de registro oficial de suspeita é destacada; o parecer R15 continua explícito. A consulta cadastral é relativa à observação e à data da consulta, não autenticação contínua. Ações de consulta, consentimento, exportação JSON R13 e execução do SVM permanecem disponíveis. A Random Forest permanece em painel administrativo separado, com avaliação retrospectiva e consentimento; seu escore nunca altera R15. A seção Modelos conserva o laboratório R19.

## Aceite manual

1. Admin: em Redes, abra a observação recente do AP autorizado de 5 GHz, com referência ativa. Consulte evidências. Se R15 retornar COMPATIBLE, verifique o novo título e sua explicação. Se outro estado ocorrer, examine evidências, não force o rótulo.
2. Abra detalhes técnicos e execute SVM apenas para AP autorizado. Confira escore e limiar originais. Teste exportação e ausência de alteração do banco por consulta de leitura.
3. Reproduza histórico autorizado R19 quando existirem seis ou mais registros comparáveis e contíguos. O painel pode se abster. Confirme que o parecer não é alterado pela Random Forest.
4. Em Modelos, reproduza a avaliação R19: TP 754, TN 2100, FP 41, FN 5; três avisos consecutivos (pós-hoc) por período: TP 24, TN 22, FP 2, FN 0. Não são resultados independentes nem validação da identidade de um AP.
5. Em rede desconhecida, verifique que ausência de cadastro ou de modelo não vira garantia. Teste perfil comum: sem consultas experimentais privilegiadas, sem escores e dados técnicos restritos. Verifique BSSID mascarado, tema claro/escuro, teclado e janela estreita. Os 14 cenários artificiais e cinco novos testes UI cobrem a apresentação, não detecção científica.

## Empacotamento

O build desktop é obrigatório no roteiro. O instalador Windows acadêmico é opcional após aceite manual (`-ValidateOnly -BuildInstaller`), com certificado confiável configurado pelo operador. A verificação numérica do backend e o smoke HTTP originais permanecem obrigatórios. Não desative Smart App Control nem use a opção de instalador sem assinatura. Após assinatura, ainda falta instalar e verificar login, varredura, modelos, laboratório e histórico em ambiente autorizado. A R20 não autoriza uso operacional da Random Forest ou do SVM experimental; não promove resultados a análise oficial. O instalador mantém a versão de pacote 0.1.0 e usa nome R20 para rastreabilidade. Guarde os relatórios e checksums.
