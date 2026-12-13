# R12.07 — apresentação de evidências locais

## Escopo

O R10 `0.2.0-candidate` e seus seis artefatos fixados permanecem inalterados. O teste externo em 5.758 medições de períodos experimentais com/sem ataque obteve 0% de sensibilidade no limiar congelado; não há aprovação de detecção. A avaliação exploratória de 2024 usa agregações de múltiplos sensores que o coletor Windows não fornece diretamente. Nenhum modelo derivado desses dados é integrado neste patch. Dados protegidos e bancos operacionais não são utilizados nos testes.

## Alteração

- Nova consulta POST de leitura, `/api/v1/model/experimental/evidence`, limitada a 20 IDs únicos de observações do perfil atual. Usa a capacidade `models`, com autorização administrativa assinada já existente, e os bloqueios de ambiente experimental/acadêmico. Não executa inferência nem grava resultados ou alertas.
- Resultados R10 são consultados pelo ID exato da observação e versão; a comparação cadastral usa a referência vigente e só é calculada para varredura concluída. A ausência de resultado não significa normalidade nem falta de autorização comprovada. O resultado registrado é histórico, não certificação de autorização ou da condição atual. A interface exibe as datas das duas evidências.
- As tabelas Redes e Varreduras, e os detalhes de uma observação, apresentam as evidências após solicitação explícita do administrador. Mudanças de página, observação, perfil, papel, ou nova análise manual invalidam o estado visual da consulta correspondente. Não há consultas automáticas adicionais. Para atualizar a evidência, clique novamente no botão.
- A análise oficial e seus filtros permanecem separados. Quando não há modelo oficial ativo, o estado passa a ser “Sem análise oficial”. A disponibilidade oficial no Dashboard permanece corretamente indisponível. A conta comum não recebe a consulta administrativa do R10. Nenhuma regra de alertas, aprovação ou publicação é modificada.

## Aceite direcionado

1. Feche o ETD, preserve o backup R11, aplique o kit na raiz do projeto e execute `scripts/test_r12_07.ps1` conforme instruções. O script usa testes sintéticos e o autoteste numérico do pacote original; não usa coletas protegidas. `-BuildInstaller -AllowUnsigned` é exclusivo de distribuição acadêmica privada. O script de empacotamento existente mantém o nome legado do instalador R11 e preserva a pasta de release anterior.
2. Abra a nova compilação, entre como administrador com MFA, confira o modelo R10. Faça nova varredura em ambiente autorizado, com referência previamente conferida. Carregue o candidato e analise a varredura conforme R11. Na tabela, clique em “Consultar evidências desta página”. Confira se a mesma observação apresenta o estado R10 correspondente ao histórico (mesmo ID). Redes sem resultado devem ficar “Sem resultado registrado”.
3. Confira uma referência correspondente e uma divergência cadastral conhecida, se houver. Não cadastre redes sem autorização e não realize ataques. Divergências não são ataques confirmados; ausência de indicação estatística não demonstra segurança.
4. Abra Redes e consulte a página. Abra Detalhes e consulte a observação. Troque página, observação e perfil: resultados de uma consulta não devem ser atribuídos a outras observações. Após logout/entrada como conta comum, o botão e a coluna administrativa não podem aparecer. Não altere as permissões da própria conta.
5. Compare a contagem de resultados experimentais antes e depois da consulta e confirme que os alertas oficiais não mudaram por causa desta operação de leitura. Preserve capturas com identificadores mascarados, log de validação e novo inventário do instalador. O aceite de interface e instalação não equivale a validação científica.

## Limitações de verificação

A avaliação de eficácia do R10 permanece insuficiente. Esta alteração não oferece um classificador operacional aprovado; é uma apresentação fiel de evidências já existentes. A validação Windows, TypeScript/Vitest completos e build do instalador precisam ser executados no ambiente original.
