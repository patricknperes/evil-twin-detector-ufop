# ETD — Redesign / Fase 01

Base: v23.17, Fase 00. Referência: ETD Brand Assets v12 / Design System oficial v1.0.

**Status: código da fundação preparado; gate de instalação e validação integrada pendente.** Nenhuma tela foi migrada. A paleta e fontes atuais continuam ativas até a Fase 02. Não há modificações em Electron, IPC, Android, contratos, backend, dados ou processamento científico.

## Aplicação no Windows

Feche a aplicação e faça backup do diretório e dos dados locais. O ZIP incremental contém somente as alterações acumuladas das fases 00 e 01, com caminhos relativos à raiz existente; extraia-o sobre a pasta do projeto, sem criar uma pasta aninhada. O ZIP completo contém o código-fonte limpo, em uma pasta `evil-twin-detector-2.0`. Não substitua nem apague os dados locais pelo ZIP completo. Use a instalação existente para preservar configurações e dados.

Na raiz do projeto (PowerShell, Node >= 22, npm >= 10):

```powershell
npm install
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run check:tailwind
npm --workspace @etd/desktop run test:ui
npm run build:desktop
npm run dev:desktop
```

O `package-lock.json` original é mantido no ZIP completo. O manifesto do desktop contém novas dependências; o lock precisa ser regenerado pelo primeiro `npm install` bem-sucedido. Não execute `npm ci` antes de sincronizar o lock. Não use `--force` nem `--legacy-peer-deps`. Mantenha o lock resultante para as próximas fases. Para abrir o aplicativo, preserve a configuração e o ambiente Python já utilizados antes do redesign.

## Alterações

- Corrigir `TypographyVariantsOptions` importado do caminho público e remover opção `exact` incompatível no teste de histórico, preservando a comparação exata por regex.
- Tailwind CSS e plugin Vite 4.1.10; configuração CSS sem Preflight, com fontes de classes explícitas em `ui/primitives/`. A versão foi selecionada para coincidir com o compilador disponível neste ambiente. Mantém `base: './'`, `dist-renderer`, porta e host originais.
- Alias `@/` no Vite e TypeScript; `components.json` registra estilo new-york como base técnica, CSS, aliases e Lucide. Não houve execução do CLI nem cópia de temas prontos. Não rodar `shadcn init`/`apply` sobre o projeto. Componentes serão adicionados manualmente.
- `cn` combina `clsx` e `tailwind-merge`; `Separator` usa Radix e o token temporário `--etd-border`. Não está ligado às telas existentes. Esta primitiva é uma prova de integração, não o catálogo completo.
- Novas classes ficam restritas à pasta de primitivas. Nas próximas fases, ampliar `@source` explicitamente para pastas migradas. Preflight continua desabilitado durante a coexistência MUI/Tailwind. Os tokens e a ponte de tema atual serão adaptados na Fase 02.

## Validação nesta entrega

| Teste | Resultado |
|---|---|
| TypeScript contratos, Electron, renderer após correções e antes das novas dependências | OK, código de saída 0 |
| Compilação CSS real com Tailwind 4.1.10 local | OK: 6 classes, token resolvido via variável, sem Preflight, fontes explícitas |
| Instalação / resolução do lock | Bloqueada: EAI_AGAIN (registry.npmjs.org) |
| TypeScript completo após novas dependências | Bloqueado: módulos tailwind-merge e @radix-ui/react-separator indisponíveis |
| Vitest | Não iniciado: binário Rollup Linux ausente no ZIP de dependências Windows |
| Vite + Electron/Windows | Não validados |
| Verificação estrutural | OK |

O teste `redesign-foundation.test.tsx` foi escrito, mas não executado neste ambiente. Ele cobre combinação de classes, ref e semântica acessível do separador. O teste `check-tailwind.cjs` valida a compilação do CSS com candidatos explícitos; não substitui o teste de integração do scanner do Vite. Após instalação, a verificação de build deve confirmar a emissão do CSS e o funcionamento normal das telas legadas. Verifique login, troca de tema, navegação e uma tela com Data Grid. As pendências de tipagem Android e verificador histórico apontadas na Fase 00 ficam fora desta etapa.

## Arquivos e preservação

O ZIP completo exclui dependências, ambientes virtuais, caches, builds, metadados locais do Supabase e dados científicos processados/resultados; o incremental não contém esses dados nem lockfile. Nenhum arquivo de origem é excluído na instalação incremental. O inventário e relatório da Fase 00 são mantidos em `docs/redesign/`. O manifesto registra SHA-256 dos arquivos alterados. As fases seguintes devem utilizar este código mais o lock gerado na máquina de desenvolvimento.
