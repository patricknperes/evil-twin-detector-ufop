# ETD — Redesign / Fase 02

Base: v23.17 + Fase 01. Referência: ETD Brand Assets v12, Design System Oficial v1.0 (aprovado visualmente).

Status: código implementado; instalação e build integrados pendentes. Esta fase substitui a identidade cromática legada, adapta as fontes e integra os ativos oficiais sem refazer as telas. A interface Android, IPC, autenticação, regras de negócio, backend, contratos e dados científicos foram preservados. A única alteração no processo principal do Electron é de apresentação: ícone local e cor inicial da janela. O ícone do instalador foi configurado em release/electron-builder.yml, ainda sem build de instalador.

## Instalação acumulativa

Faça backup e feche o aplicativo. Extraia ETD_Redesign_Fase_02_Atualizacao.zip sobre a raiz do projeto, sem pasta aninhada. Este ZIP inclui as alterações das fases 00, 01 e 02 e não contém lockfile, dados privados nem dependências instaladas. Na raiz, execute:

```powershell
npm install
npm run typecheck:contracts
npm run typecheck:desktop
npm --workspace @etd/desktop run check:tailwind
npm --workspace @etd/desktop run test:ui
npm run build:desktop
npm run dev:desktop
```

Não execute npm ci antes do npm install bem-sucedido. Mantenha o lockfile resultante. O projeto completo preserva o lockfile de origem (não sincronizado com as novas dependências). Preserve .env, banco local, ambiente Python e demais configurações. O pacote de fontes será instalado via Fontsource; nenhum arquivo de fonte está no ZIP. Não há CDN nem acesso externo em runtime. Vite usa assetsInlineLimit: 0 para manter os ativos locais separados, sem mudar a CSP.

## Alterações

- tokens/colors.ts: valores oficiais exatos (22 chaves em cada tema, cores puras e neutras); adapter sysColors.ts mantém a API MUI atual. Variáveis CSS geradas pela ponte GlobalStyles a partir da mesma fonte; --etd-sidebar agora representa cor, --etd-sidebar-width representa dimensão.
- tokens/typography.ts e sysFonts.ts: famílias Geist Variable e Geist Mono Variable, escala oficial; dependências @fontsource-variable/geist e @fontsource-variable/geist-mono 5.3.0 substituem as duas dependências antigas apenas no desktop. A execução não depende de fontes instaladas no Windows após build. Subtítulos legados mapeiam a escala de corpo/label; corpo secundário mantém peso regular.
- tokens/icons.ts: Lucide 16/20/24/32/48/64, stroke 2 e alvo recomendado 44 px. Controles existentes conservam dimensões nesta fase; novos componentes devem observar 44 px na Fase 03.
- AppProviders: mantém chave de armazenamento existente, segue matchMedia e atualiza data-etd-theme no HTML. Tailwind dark: usa o tema efetivo, sem Preflight; a ponte CSS de tokens ainda é montada por MUI e deve ser separada ao remover MUI.
- MUI: cores, ação hover/selected, foco e superfícies semânticas de Notice/StateTag. ECharts herda a paleta e fonte via tema existente; nenhuma mudança de dados. Logotipos SVG oficiais sem redesenho, com BrandLogo horizontal/símbolo/institucional e variantes claras/escuras. Demais assinaturas preservadas para fases futuras. Painel do login usa preto e branco fixos, com slogan oficial; barra lateral usa símbolo adaptado ao tema. Não houve redesign estrutural do login/sidebar.
- Ícone oficial em public/brand (SVG, ICO, PNG), favicon, BrowserWindow e configuração do instalador. A cor inicial da janela é clara; a preferência do renderer é aplicada no React, então o primeiro frame escuro não está garantido nesta etapa.
- Não foram incorporadas ilustrações candidatas não aprovadas, nem componentes Uiverse.

## Validações realizadas

- Comparação exata dos 44 valores de tema e 11 estilos tipográficos com JSON da marca; 15 arquivos gráficos conferidos byte a byte contra os mestres.
- TypeScript contratos e Electron OK. Renderer com apenas os dois erros de dependências da Fase 01 (tailwind-merge e @radix-ui/react-separator ausentes); não houve diagnóstico adicional de tipagem com a árvore local disponível. As fontes e o plugin Vite também não estão instalados localmente.
- Compilador real Tailwind 4.1.10: 14 classes e variante dark, sem Preflight. Candidatos explícitos, não teste do scanner Vite.
- Execução direta React/MUI + jsdom e Testing Library com transpile TypeScript local: tema explícito, persistência, mudança de sistema, seleção de URL de SVG e cleanup em StrictMode passaram. A importação SVG foi adaptada para Node neste ensaio; não é validação de renderização de imagem, fontes ou build Vite. Testes Vitest adicionados, suíte não executada (binário Rollup Linux ausente, dependências não instaladas). Estrutura estática OK.
- Instalação npm e lockfile: bloqueio anterior de rede EAI_AGAIN; os novos pacotes não estão no cache local. Sem lockfile fabricado. Build Vite, Electron no Windows e instaladores pendentes. Fontes efetivamente renderizadas e responsividade após aumento de escala exigem teste visual. Preferência do Android e erro histórico de codificação permanecem fora do escopo.

A Fase 03 implementará a biblioteca de componentes próprios do catálogo aprovado, mantendo contratos atuais e migração seletiva. A validação integrada deve confirmar a compatibilidade do MUI, Tailwind, fontes locais, ícones e layout em janelas de 640x440 e maiores, bem como login e navegação.
