# R11.03 — Gestão administrativa de referências confiáveis

Patch incremental para a base R10.14/R11.02.01. Fecha o fluxo local de consulta,
aprovação explícita e revogação de referências sem depender de comandos CLI.

- A página Modelo e referências oferece formulário, consulta paginada de vigência e revogação em dois passos.
- O operador verifica previamente o SSID, os BSSIDs, o protocolo de segurança e o contexto do adaptador.
- Cada operação administrativa requer a autorização existente (MASTER_ADMIN, MFA e grant assinado no backend).
- O ator é o perfil autenticado; a API não aceita identidade, revisão ou contexto arbitrário enviados pelo renderer.
- Uma referência ativa deve ser revogada antes de uma nova revisão. O histórico permanece.
- Referências antigas não retornam automaticamente à vigência depois de uma revogação.
- Não há migração, treinamento, promoção de modelo, alteração de lacres, inclusão automática na campanha ou publicação experimental.

## Testes e instalação

Fechar a aplicação em execução. Preservar o backup privado R10.17 e quaisquer
alterações posteriores. Extrair o ZIP na raiz do projeto existente. Ativar a
venv usada anteriormente e executar em PowerShell:

```powershell
Unblock-File -LiteralPath '.\scripts\test_r11_03.ps1'
.\scripts\test_r11_03.ps1
```

O script executa os testes locais Python (a integração remota Supabase permanece
excluída), política F01, TypeScript, Vitest, build e smoke HTTP. Não usa a base de
produção nem o teste científico lacrado. Confirme no terminal o resultado.

Após a aprovação dos testes, iniciar com o comando R10 utilizado anteriormente.
Entrar como administrador com MFA, abrir Modelos e referências, conferir a
consulta e aprovar somente uma referência real cuja identidade e autorização já
foram verificadas, se necessário. Não cadastrar redes desconhecidas para fazer
o teste. Verificar a vigência e, apenas para referência que possa ser revogada,
confirmar o fluxo de revogação. Não confundir referência confiável com
aprovação científica do modelo.

## Limitações

A integração do candidato R10 segue exploratória, manual e administrativa.
Não se declara modelo de produção nem detector de ataque validado.
O ambiente de preparação permitiu checagens de sintaxe Python/TypeScript e
validação isolada de esquema; a suíte integrada e o build exigem as dependências
do projeto no ambiente Windows do operador.
