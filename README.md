<div align="center">
  <h1>Evil Twin Detector</h1>
  <p><strong>Observação de redes Wi-Fi e investigação de indícios de ataques Evil Twin</strong></p>
  <p>Trabalho de Conclusão de Curso · Engenharia de Computação · UFOP · 2026</p>
  <p><code>v1.0.0</code> &nbsp;·&nbsp; Windows x64 &nbsp;·&nbsp; Projeto acadêmico</p>
</div>

<p align="center">
  <a href="#sobre-o-projeto">Projeto</a> ·
  <a href="#funcionalidades">Funcionalidades</a> ·
  <a href="#arquitetura">Arquitetura</a> ·
  <a href="#instalação">Instalação</a> ·
  <a href="#desenvolvimento-local">Desenvolvimento</a> ·
  <a href="#autoria">Autoria</a>
</p>

## Sobre o projeto

> **Edição pública de avaliação acadêmica.** O pacote de dados e o modelo Random Forest da reprodução acadêmica não acompanham esta cópia. As duas reproduções offline permanecem indisponíveis sem o pacote autorizado. A versão acadêmica original é preservada separadamente.

O **Evil Twin Detector (ETD)** é uma aplicação desktop defensiva desenvolvida no contexto do Trabalho de Conclusão de Curso II de Engenharia de Computação da Universidade Federal de Ouro Preto (UFOP).

Um ataque Evil Twin consiste na criação de um ponto de acesso que imita uma rede Wi-Fi legítima, buscando induzir dispositivos a se conectarem à infraestrutura controlada por terceiros. Como redes legítimas também podem compartilhar um mesmo SSID e apresentar variações naturais de sinal, a presença de uma diferença isolada não permite concluir que existe um ataque.

O ETD reúne observações de rádio, informações de proteção, referências cadastradas, histórico e resultados experimentais de aprendizado de máquina para apoiar a investigação de divergências. O objetivo é apresentar evidências compreensíveis, sem confundir anomalias estatísticas com a confirmação da identidade de um ponto de acesso.

> **Escopo acadêmico.** A aplicação não autentica fisicamente pontos de acesso nem garante a segurança de uma rede. Ausência de indícios não equivale a ausência de ataques. Os modelos experimentais não estão aprovados para uso operacional em produção.

## Funcionalidades

| Área | Recursos |
| --- | --- |
| Painel inicial | Indicadores de atividade, estado do coletor e informações operacionais. |
| Varreduras | Observação manual ou periódica de redes Wi-Fi, com seleção de interface e histórico. |
| Redes | Consulta de SSID, BSSID, intensidade do sinal, canal, frequência e proteção, conforme disponibilidade do adaptador. |
| Evidências | Apresentação de divergências, comparação com referências autorizadas e contexto histórico; possibilidade de análise inconclusiva. |
| Histórico e alertas | Consulta de registros, filtragem, acompanhamento de avisos e exportação autorizada de relatórios. |
| Laboratório científico | Coleta, organização de datasets, treinamento, avaliação e gerenciamento de modelos, condicionados às verificações de integridade e autorização. |
| Autenticação | Identidade por Supabase, controle de acesso e MFA para operações administrativas elegíveis. |
| Interface | Temas claro e escuro, componentes reutilizáveis e navegação responsiva. |

A aplicação observa redes sem iniciar ataques ou conectar-se automaticamente a pontos de acesso suspeitos. Realize experimentos ativos somente em ambientes próprios ou expressamente autorizados.

## Arquitetura

```mermaid
flowchart LR
    U[Usuário] --> UI[Interface React / TypeScript]
    UI -->|IPC restrito| E[Processo principal Electron]
    E -->|HTTP local autenticado| API[FastAPI]
    E -->|Autenticação| ID[Supabase]
    API --> C[Coletor Wi-Fi nativo]
    API --> DB[(SQLite local)]
    API --> M[Análise e modelos autorizados]
    API --> L[Laboratório científico]
```

O processo principal do Electron coordena o ciclo de vida do backend e a comunicação autenticada com a API local. O renderer apresenta os dados por meio das interfaces de comunicação permitidas. O laboratório é separado das operações comuns, e a disponibilidade de modelos depende dos controles de autorização e proveniência.

| Camada | Tecnologias |
| --- | --- |
| Desktop | Electron, React, TypeScript, Vite, Tailwind CSS, Lucide, ECharts |
| Backend | Python, FastAPI, Uvicorn, Pydantic |
| Persistência | SQLite, SQLAlchemy, Alembic |
| Coleta Windows | Native Wi-Fi API (`wlanapi.dll`) |
| Aprendizado de máquina | NumPy, SciPy, scikit-learn, joblib |
| Identidade | Supabase Auth, OAuth, MFA |
| Testes e empacotamento | Vitest, Testing Library, Pytest, PyInstaller, Electron Builder, NSIS |

## Estratégia de análise

O sistema distingue observações de rádio, evidências cadastrais e resultados estatísticos. A interpretação considera a disponibilidade e a qualidade dos atributos, a compatibilidade das referências e as condições de coleta.

O trabalho investiga One-Class SVM (OCSVM), Isolation Forest e Random Forest. O OCSVM foi utilizado na pesquisa como candidato experimental congelado, não incluído no instalador público; a Random Forest possui uma avaliação retrospectiva separada, que não modifica o parecer operacional. A abordagem híbrida combina indicadores observacionais e contextuais de forma conservadora.

### Resultados e limitações

Na avaliação externa do candidato OCSVM, foram analisadas 5.758 medições: 4.266 verdadeiros negativos, 1.492 falsos negativos, nenhum verdadeiro positivo e nenhum falso positivo. A acurácia foi de aproximadamente 74,1%, mas a sensibilidade foi nula. Esse resultado não comprova capacidade de generalização para detecção de ataques reais.

A avaliação retrospectiva da Random Forest sobre dados de um experimento conhecido também não equivale a um teste independente em outros ambientes. As coletas correlacionadas e as diferenças de sensores, posição, cadência e referência limitam a interpretação dos resultados. A interface deve poder abster-se de emitir um parecer quando as evidências não forem suficientes.

Referência externa do estudo: [Banakh (2026), DOI 10.3390/fi18100539](https://doi.org/10.3390/fi18100539). Os direitos de redistribuição dos dados e derivados incorporados precisam ser confirmados antes da publicação pública.

## Instalação

A edição pública de avaliação **1.0.0** foi empacotada para Windows x64 em 13 de dezembro de 2026. O autor relatou sucesso no teste local do instalador `Evil Twin Detector-1.0.0-win-x64.exe` (209.169.177 bytes). O artefato não possui assinatura digital e não incorpora o candidato privado nem o pacote de reprodução Random Forest. A edição acadêmica original permanece separada.

A distribuição pública do instalador ainda não está autorizada. Quando houver um artefato público revisado, a instalação deverá seguir a documentação da release correspondente, com verificação do SHA-256 e da assinatura, quando disponível. Não desative mecanismos de segurança do sistema para executar um instalador.

## Desenvolvimento local

### Pré-requisitos

- Windows 11 x64 com adaptador Wi-Fi compatível e serviço de rede sem fio ativo.
- Node.js 22 ou superior e npm 10 ou superior; ambiente utilizado na validação: Node.js 24 e npm 11.
- Python 3.12 (versão utilizada nos testes Windows), Git e PowerShell.
- Projeto Supabase autorizado, com autenticação e políticas configuradas, para uso das funções que dependem de identidade.

### Dependências

Na raiz do repositório, em PowerShell, com nenhum outro ambiente virtual ativo:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".[science]" pytest pytest-asyncio httpx
npm ci --no-audit --no-fund
```

### Configuração de identidade

Configure uma instância própria de Supabase e revise as migrações, políticas de acesso e funções em `infra/supabase/` antes de utilizá-la. A aplicação desktop aceita a URL pública do projeto e a chave publicável de cliente através de configuração local ou das variáveis `ETD_SUPABASE_URL` e `ETD_SUPABASE_PUBLISHABLE_KEY`. Para a aplicação instalada, consulte:

```powershell
python scripts/configure_desktop_public.py --help
```

Informe o diretório `userData` real da aplicação e apenas os valores públicos de cliente. `release/public-config.example.json` documenta o formato de configuração. Configure os redirecionamentos OAuth conforme o ambiente; a aplicação utiliza o protocolo `eviltd://auth/callback` e o fluxo de navegador previsto no código.

Chaves privilegiadas, senhas, tokens e segredos de assinatura devem permanecer fora do repositório e do instalador. O perfil administrativo depende de autorização real no provedor e de MFA; não substitua essas verificações por credenciais embutidas.

### Executar a aplicação

```powershell
npm run typecheck -w @etd/desktop
npm run dev:desktop
```

Com a identidade configurada, autentique-se, selecione um adaptador e inicie uma varredura explicitamente. O backend é iniciado pelo desktop e não deve ser exposto à rede externa.

### Testes

```powershell
npm run typecheck -w @etd/desktop
npm run test:ui -w @etd/desktop
python -m pytest tests -q
npm run build -w @etd/desktop
```

Interrompa a validação se um comando apresentar erro. Em 13 de dezembro de 2026, após as correções de privacidade e as atualizações compatíveis das dependências, a edição pública 1.0.0 apresentou:

| Verificação | Resultado |
| --- | --- |
| TypeScript desktop | Sem erros |
| Vitest | 437 testes aprovados, 3 ignorados, 72 arquivos |
| Pytest | 406 testes aprovados, 6 ignorados, 6 subtestes aprovados |
| Reprodução acadêmica Random Forest | Ausência do pacote confirmada; 4 verificações de proteção e matemática aprovadas |
| Build desktop | Electron e renderer compilados |
| Instalador Windows | Gerado; teste local relatado pelo autor |

Total: 843 testes automatizados aprovados e 9 ignorados, além de 6 subtestes Python. Os três testes de reprodução que exigem dados privados foram ignorados na edição pública; as verificações de indisponibilidade segura foram executadas. Os testes verificam contratos e comportamentos do software, não eficácia científica. A validação integrada e de instalação prevista na Fase 15 possui escopo mais amplo que o teste local relatado; não se declara homologação integral em outros computadores ou para produção.


### Empacotamento Windows

O build completo requer Windows x64, dependências instaladas e PyInstaller. Consulte as opções e as condições do empacotador:

```powershell
python -m pip install pyinstaller==6.22.3
python scripts/build_release.py --help
```

O empacotamento usa `scripts/build_release.py` e `release/electron-builder.yml`. A edição acadêmica aceita exclusivamente o candidato privado verificado com `scripts/stage_academic_candidate.py`; a edição padrão não promove modelos experimentais a produção. Os arquivos gerados e inventários SHA-256 ficam em `release-out/`. A compilação de uma release distribuível deve utilizar artefatos e configurações autorizados, respeitar as verificações existentes e passar por validação de instalação.

O repositório também contém implementações para Linux e Android. Não há, nesta versão, declaração de equivalência de funcionalidades, suporte integral ou validação de instaladores dessas plataformas.

## Estrutura do repositório

```text
evil-twin-detector/
├── apps/           # Desktop e implementação Android
├── config/         # Contratos de configuração e políticas
├── docs/           # Documentação técnica e científica
├── infra/          # Infraestrutura de identidade e controle de acesso
├── packages/       # Contratos compartilhados
├── release/        # Configuração de empacotamento
├── research/       # Código do pipeline de pesquisa
├── scripts/        # Ferramentas de validação e build
├── services/       # Backend local
├── tests/          # Testes automatizados
└── README.md
```

A versão pública deverá conter somente materiais revisados. Os registros históricos de desenvolvimento e validação são mantidos para rastreabilidade, sem serem tratados como comprovação de aprovação científica ou de prontidão para produção.

## Segurança, privacidade e uso responsável

O projeto utiliza armazenamento local e controle de permissões. Identificadores de redes são tratados com mascaramento na apresentação e mecanismos de pseudonimização nas exportações científicas elegíveis. O mascaramento visual não equivale a anonimização integral do banco; proteja os dados locais e não divulgue capturas, BSSIDs, chaves de pseudonimização ou informações pessoais.

Os datasets, modelos, relatórios privados, credenciais e evidências de implantação não devem ser publicados sem revisão de proveniência, direitos e privacidade. Os resultados devem ser interpretados como apoio à investigação, não como garantia de segurança. Eventuais falhas devem ser comunicadas ao responsável pelo projeto sem incluir segredos em issues públicas.

### Auditoria de dependências e riscos residuais

Na preparação de 13 de dezembro de 2026, a auditoria `npm audit --package-lock-only --omit=dev` retornou zero vulnerabilidades conhecidas nas dependências de produção. A auditoria Python com `pip-audit` sobre 47 dependências fixadas também não identificou vulnerabilidades conhecidas. A auditoria NPM completa ainda sinalizou 11 pacotes na árvore de desenvolvimento: 1 de gravidade alta e 10 moderada, associados a `tar`, `glob` e dependências transitivas do empacotador. As atualizações compatíveis de `cross-spawn` e `minimatch` foram aplicadas e os testes foram repetidos.

Esses resultados são específicos do inventário e da data auditados, não uma garantia de segurança do executável, de componentes nativos ou da cadeia de compilação. Não foi aplicado `npm audit fix --force`, para evitar alterações incompatíveis. Até a resolução ou avaliação formal desses riscos, utilize um ambiente de compilação isolado, com dependências verificadas e sem credenciais desnecessárias; não processe arquivos compactados não confiáveis durante o empacotamento. Revise os avisos de segurança e as dependências novamente antes de cada release. O instalador é de avaliação acadêmica, sem assinatura e sem aprovação para produção.

## Trabalhos futuros

- Ampliar e diversificar as coletas em ambientes reais e controlados.
- Investigar referências temporais por meio de monitoramento contínuo em condições conhecidas.
- Avaliar a generalização dos modelos com conjuntos externos independentes.
- Aprofundar a explicabilidade e a combinação de indicadores.
- Validar empacotamento, compatibilidade e desempenho em outros dispositivos.

## Autoria

**Patrick Peres Nicolini** — Engenharia de Computação, Universidade Federal de Ouro Preto (UFOP), 2026.

Projeto de Trabalho de Conclusão de Curso II, associado à monografia *Desenvolvimento do Evil Twin Detector*.

## Licença e disponibilidade

O código-fonte próprio e a documentação de software de titularidade de Patrick Peres Nicolini são licenciados sob a [MIT License](LICENSE), inclusive os trechos próprios da versão 1.0.0 identificada pelo commit `8754f13`.

As licenças e os avisos de terceiros permanecem aplicáveis aos respectivos componentes. A licença MIT do código próprio não concede direitos sobre marcas institucionais, logotipos, ilustrações, dados de pesquisa, modelos ou outros materiais de terceiros. Consulte [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) para informações sobre o escopo e as pendências da distribuição binária.

A disponibilização pública do instalador permanece condicionada à conclusão da revisão de direitos, licenças de terceiros, privacidade e configuração de distribuição.
