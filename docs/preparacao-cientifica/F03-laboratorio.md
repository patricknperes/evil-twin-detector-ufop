# F03 — Laboratório administrativo

Base: F02. Sem mudanças no backend, contratos, banco, dependências ou algoritmos.

- Laboratório disponível somente para `MASTER_ADMIN` autenticado com `aal2`; o menu Administração mantém o acesso anterior para configuração de MFA. Perda de acesso retorna à tela permitida pelo guard existente.
- Coleta, importações, consulta de modelos/referências e métricas/relatórios reutilizam operações existentes protegidas na F01. Alertas ficam separados das métricas para todos os perfis.
- Datasets, Treinamento e Avaliação são páginas de preparação, com navegação funcional e requisitos explícitos. Não consultam inventário de arquivos, não iniciam CLI, não simulam jobs, não exibem resultados fabricados. F04 deverá integrar essas operações com autorização, validação de entradas e resultados reais.
- Importações mantidas como rota independente dentro do laboratório para preservar a interface existente. Android e isolamento de arquivos continuam pendentes (F05); implantação da Edge Function e OAuth continuam na F06.

Validação local (Linux): Python 126 aprovados, 4 ignorados (Supabase real); TypeScript renderer e Electron sem erros; F01 20, F02 21, F03 19 verificações aprovadas. Lockfile consistente. Vitest bloqueado antes de executar por ausência de `@rollup/rollup-linux-x64-gnu` no conjunto de dependências Windows. Não foram realizados build Electron, teste visual, login remoto, coleta ou treinamento.

No Windows, execute `node scripts/check_laboratory_f03.cjs` e `npm run typecheck:desktop`; testes de interface: `npm --workspace @etd/desktop run test:ui -- laboratory-f03`. O script de validação integrada Windows também inclui verificações F01–F03.
