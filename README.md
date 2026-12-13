<div align="center">
  <img src="apps/desktop/renderer/public/brand/app-icon.png" alt="Símbolo do Evil Twin Detector" width="92" />
  <h1>Evil Twin Detector</h1>
  <p><strong>Observação de redes Wi-Fi e investigação de indícios de ataques Evil Twin</strong></p>
  <p>Trabalho de Conclusão de Curso · Engenharia de Computação · UFOP · 2026</p>
  <p>Windows x64 · Pesquisa acadêmica · Licença MIT (código próprio)</p>
  <p>
    <a href="https://github.com/patricknperes/evil-twin-detector-ufop/releases">Releases</a> ·
    <a href="#sobre-o-projeto">Projeto</a> ·
    <a href="#interface">Interface</a> ·
    <a href="#funcionalidades">Funcionalidades</a> ·
    <a href="#arquitetura">Arquitetura</a> ·
    <a href="#instalação">Instalação</a> ·
    <a href="#desenvolvimento-local">Desenvolvimento</a>
  </p>
</div>

<p align="center">
  <img src="docs/images/dashboard-light.png" alt="Painel inicial em modo claro, com indicadores operacionais e atividades recentes" width="100%" />
</p>
<p align="center"><sub>Figura 1 — Painel geral do Evil Twin Detector. Fonte: elaborado pelo autor (2026).</sub></p>

## Sobre o projeto

O **Evil Twin Detector (ETD)** é uma aplicação desktop desenvolvida como parte do Trabalho de Conclusão de Curso de Engenharia de Computação da Universidade Federal de Ouro Preto (UFOP). A proposta investiga como técnicas de detecção de anomalias e análise contextual podem auxiliar na identificação de indícios de ataques Evil Twin em redes Wi-Fi.

Um ataque Evil Twin ocorre quando um ponto de acesso fraudulento imita uma rede legítima para induzir usuários a se conectarem a uma infraestrutura não autorizada. Como diferentes pontos de acesso legítimos também podem compartilhar o mesmo nome e apresentar mudanças naturais na intensidade do sinal, a análise não pode depender de uma única característica.

O ETD reúne informações observáveis de identidade, configuração de proteção, histórico e radiofrequência. A aplicação permite examinar divergências e apresentar pareceres acompanhados de evidências, inclusive quando não há informações suficientes para uma avaliação conclusiva.

> **Escopo acadêmico:** o ETD não autentica a identidade física de pontos de acesso, não garante a segurança de redes e não comprova a ocorrência de ataques. Os modelos experimentais não estão aprovados para operação em produção.

## Interface

A interface desktop dispõe de temas claro e escuro, navegação responsiva, componentes compartilhados e apresentação de estados de disponibilidade e análise.

<details>
  <summary><strong>Dashboard em modo escuro</strong></summary>
  <br />
  <img src="docs/images/dashboard-dark.png" alt="Painel inicial em modo escuro" width="100%" />
  <p><sub>Figura 2 — Painel geral em modo escuro.</sub></p>
</details>

| Varreduras de redes | Análise de uma observação |
| :---: | :---: |
| ![Módulo de varreduras manuais e periódicas](docs/images/scans.png) | ![Parecer da observação com identificadores ocultados](docs/images/network-analysis.png) |
| *Figura 3 — Aquisição e registros de varreduras.* | *Figura 4 — Parecer, proteção Wi-Fi e correspondência cadastral.* |
| **Histórico** | **Laboratório científico** |
| ![Histórico de análises e elegibilidade](docs/images/history.png) | ![Fluxo de coleta, datasets, treinamento, avaliação e modelos](docs/images/laboratory.png) |
| *Figura 5 — Consulta de análises e resultados.* | *Figura 6 — Fluxo científico em cinco etapas.* |
| **Conta e segurança** | **Diagnósticos** |
| ![Sessão e autenticação multifator](docs/images/account-security.png) | ![Serviço local, banco SQLite, coletor e permissões](docs/images/settings.png) |
| *Figura 7 — Gerenciamento da conta e MFA.* | *Figura 8 — Estado operacional e diagnóstico.* |

Fonte das figuras 2 a 8: elaborado pelo autor (2026). As imagens são capturas reais da interface; identificadores de rede e um identificador interno foram ocultados para publicação. Os contadores do painel representam os registros do ambiente demonstrado, não o tamanho da campanha científica nem métricas de eficácia de detecção.

## Funcionalidades

| Módulo | Descrição |
| --- | --- |
| Dashboard | Visão geral da atividade, indicadores de operação e estado do coletor. |
| Varreduras | Coleta manual ou periódica das redes Wi-Fi observáveis pelo adaptador selecionado. |
| Análise de redes | Consulta a SSID, BSSID, RSSI, canal, frequência, proteção anunciada e evidências disponíveis. |
| Referências | Cadastro, aprovação, consulta, comparação e revogação de referências de infraestrutura autorizada. |
| Histórico e alertas | Consulta de observações e registros, filtros e exportação autorizada de relatórios. |
| Laboratório científico | Recursos de coleta científica, preparação de dados e avaliação experimental, condicionados à edição, às permissões e à disponibilidade dos artefatos. |
| Conta e segurança | Autenticação, controle de acesso e autenticação multifator para operações administrativas elegíveis. |
| Configurações | Preferências locais, aparência e diagnóstico de componentes. |

O usuário comum pode realizar varreduras e consultar informações observacionais. As operações científicas e administrativas exigem as autorizações correspondentes. A aquisição não exige associação prévia a cada rede observada; não equivale à captura integralmente passiva em modo monitor.

## Arquitetura

A aplicação separa a interface gráfica, a integração desktop, o serviço local, a aquisição de dados e a persistência. O processo principal do Electron coordena o serviço Python e expõe operações delimitadas ao renderer por meio de IPC. A análise e o armazenamento de observações ocorrem localmente; a autenticação utiliza o Supabase.

```mermaid
flowchart LR
    U[Usuário] --> UI[React e TypeScript]
    UI --> P[Preload / IPC restrito]
    P --> E[Processo principal Electron]
    E -->|API local autenticada| A[FastAPI]
    E -->|Identidade| S[Supabase Auth]
    A --> C[Coletor Native Wi-Fi API]
    A --> D[(SQLite)]
    A --> H[Análise contextual e evidências]
    H -. recursos autorizados .-> M[Modelos experimentais]
```

### Tecnologias

| Camada | Tecnologias |
| --- | --- |
| Interface | React, TypeScript, Vite, Tailwind CSS, Lucide, ECharts |
| Desktop | Electron e IPC |
| Backend | Python, FastAPI, Uvicorn, Pydantic |
| Persistência | SQLite, SQLAlchemy, Alembic |
| Coleta | Windows Native Wi-Fi API, `ctypes` |
| Aprendizado de máquina | NumPy, SciPy, scikit-learn, joblib |
| Identidade | Supabase Auth, OAuth/PKCE, MFA |
| Testes | Vitest, Testing Library, Pytest |
| Distribuição | PyInstaller, Electron Builder, NSIS |

## Metodologia e estratégia de análise

A proposta combina quatro dimensões de evidências: identidade e referências autorizadas; mecanismos de proteção anunciados; comportamento histórico; e características de radiofrequência. A qualidade e a atualidade das observações condicionam sua elegibilidade. Uma correspondência cadastral indica compatibilidade com uma referência, não comprovação criptográfica da identidade do transmissor.

A pesquisa investigou One-Class SVM, Isolation Forest e Random Forest, além de uma regra estatística robusta. Foram coletadas 566 observações em nove cenários lógicos distribuídos em cinco grupos físicos. O trabalho examinou a preparação e o particionamento dos dados, o aumento artificial do treinamento, a representação contextual e a capacidade de transferência dos modelos.

### Resultados experimentais

Os valores abaixo são resultados da monografia, não métricas de eficácia do instalador público.

| Método e protocolo | Leituras | Acurácia | Sensibilidade | Especificidade |
| --- | ---: | ---: | ---: | ---: |
| One-Class SVM absoluto — primeira avaliação externa | 5.758 | 74,09% | 0,00% | 100,00% |
| Regra robusta — avaliação contextual cronológica | 2.900 | 88,62% | 88,80% | 88,56% |
| One-Class SVM contextual — avaliação cronológica | 2.900 | 86,03% | 100,00% | 81,08% |
| Isolation Forest contextual — avaliação cronológica | 2.900 | 85,62% | 100,00% | 80,52% |
| Random Forest contextual — avaliação cronológica | 2.900 | 98,41% | 99,34% | 98,09% |

O candidato One-Class SVM absoluto foi treinado com 262 observações reais de normalidade declarada. Na primeira avaliação externa, não sinalizou nenhuma leitura associada a períodos de ataque. A Random Forest contextual obteve resultados favoráveis em uma avaliação retrospectiva cronológica de uma base previamente explorada, mas o desempenho não se manteve nas avaliações de transferência. A comparação entre protocolos distintos não constitui um ranking de eficácia geral.

**Consequentemente, a Random Forest permanece restrita à investigação experimental e não integra o parecer operacional.** A edição pública não inclui o pacote privado de dados e modelos necessário à reprodução acadêmica, nem o candidato One-Class SVM privado. Os recursos offline que dependem desses artefatos permanecem indisponíveis. Não se deve interpretar um escore experimental como probabilidade calibrada de ataque.

Fonte: NICOLINI (2026), capítulos 4, 5 e 6 da monografia, especialmente as seções 6.4, 6.6 e 6.7.

## Instalação

A plataforma principal demonstrada é **Windows 11 x64**, com adaptador Wi-Fi compatível. As implementações existentes para outras plataformas não constituem declaração de suporte equivalente.

Consulte as [releases do projeto](https://github.com/patricknperes/evil-twin-detector-ufop/releases) para verificar os artefatos disponíveis. A versão 1.0.2 preserva os refinamentos de interface e acrescenta suporte à configuração pública padrão do serviço de autenticação no instalador. A revisão de distribuição e licenças de terceiros permanece pendente. Consulte as notas da release para verificar os testes e a assinatura do instalador correspondente.

Quando houver um instalador autorizado, confira seu SHA-256 e a assinatura, quando disponível, conforme as informações da release correspondente. Não desative as proteções de segurança do sistema para executá-lo. A autenticação depende de uma configuração válida do serviço de identidade.

## Desenvolvimento local

### Pré-requisitos

- Windows 11 x64, adaptador Wi-Fi e serviço de rede sem fio ativo;
- Git, PowerShell, Node.js 22+ e npm 10+ (ambiente de validação documentado: Node.js 24 e npm 11);
- Python 3.12, conforme o ambiente Windows utilizado na validação;
- projeto Supabase autorizado, configurado com as políticas de acesso e redirecionamentos adequados.

### 1. Obter o código

```powershell
git clone https://github.com/patricknperes/evil-twin-detector-ufop.git
cd evil-twin-detector-ufop
```

### 2. Instalar as dependências

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".[science]" pytest pytest-asyncio httpx
npm ci --no-audit --no-fund
```

### 3. Configurar a autenticação

Revise as migrações, políticas e funções de [`infra/supabase/`](infra/supabase/) em uma instância Supabase autorizada. Consulte [`.env.example`](.env.example) e [`release/public-config.example.json`](release/public-config.example.json).

O desktop aceita a URL pública do projeto e a chave publicável de cliente pelas variáveis `ETD_SUPABASE_URL` e `ETD_SUPABASE_PUBLISHABLE_KEY`, ou pela configuração local prevista. A partir da versão 1.0.2, o instalador pode conter uma configuração pública padrão. A prioridade é: par completo de variáveis de ambiente, arquivo local `public-config.v1.json` e, na edição instalada, configuração empacotada. A configuração local não é sobrescrita. Somente a chave publicável ou `anon` é permitida; nunca utilize uma chave privilegiada. Configure os redirecionamentos de autenticação conforme o ambiente, incluindo o protocolo `eviltd://auth/callback` quando aplicável.

Para configurar uma instalação local, consulte:

```powershell
python scripts/configure_desktop_public.py --help
```

Nunca inclua senhas, tokens de sessão, chaves privilegiadas ou segredos de assinatura no repositório. O acesso administrativo depende das permissões e da verificação MFA efetivas.

### 4. Executar o sistema

```powershell
npm run dev:desktop
```

Com a identidade configurada, autentique-se, selecione o adaptador Wi-Fi e solicite uma varredura. O backend é iniciado pelo desktop e utiliza comunicação local; não o exponha à rede externa.

### 5. Testes e compilação

```powershell
npm run typecheck -w @etd/desktop
npm run test:ui -w @etd/desktop
python -m pytest tests -q
npm run build -w @etd/desktop
```

As verificações de software não equivalem à validação científica dos modelos. Consulte a release correspondente para conhecer as contagens e condições efetivamente verificadas. Os resultados de uma versão anterior não devem ser atribuídos automaticamente a uma nova versão.

### 6. Gerar um instalador de avaliação no Windows

Em uma estação Windows x64 com as dependências revisadas e instaladas:

```powershell
python -m pip install pyinstaller==6.22.3
python scripts/build_release.py --help
```

O empacotamento é coordenado por `scripts/build_release.py` e `release/electron-builder.yml`. Para uma compilação local **não assinada e exclusivamente de avaliação**, o empacotador aceita:

```powershell
$env:ETD_ALLOW_UNSIGNED_WINDOWS = '1'
python scripts/build_release.py --target windows
Remove-Item Env:ETD_ALLOW_UNSIGNED_WINDOWS
```

Para distribuir um instalador com autenticação disponível na primeira abertura, use `--public-config` com um arquivo `public-config.v1.json` válido, armazenado fora do repositório:

```powershell
$env:ETD_ALLOW_UNSIGNED_WINDOWS = "1"
python scripts/build_release.py --target windows --public-config "$env:APPDATA\Evil Twin Detector\public-config.v1.json"
Remove-Item Env:ETD_ALLOW_UNSIGNED_WINDOWS
```

Ajuste o caminho ao perfil real do aplicativo. Sem esse argumento, continua sendo necessária uma configuração local ou um par de variáveis de ambiente. O empacotador valida a chave e confere a configuração no ASAR final.


O resultado e seu inventário SHA-256 são gravados em `release-out/windows/`. Esse comando gera uma compilação local de avaliação; não publica automaticamente uma release nem instala atualizações em outros computadores. Uma compilação bem-sucedida não substitui testes de instalação, revisão de dependências e licenças, nem autorização de distribuição. Para a compilação assinada, utilize o fluxo de assinatura previsto no empacotador, com credenciais externas ao código.

## Estrutura do repositório

```text
evil-twin-detector-ufop/
├── apps/           # Aplicações desktop e Android
├── config/         # Configurações, contratos e políticas
├── docs/           # Documentação técnica e científica
├── infra/          # Infraestrutura de identidade e acesso
├── packages/       # Contratos compartilhados
├── release/        # Configuração do empacotamento
├── research/       # Pipeline de pesquisa
├── scripts/        # Ferramentas de validação e build
├── services/       # Serviço local
├── tests/          # Testes automatizados
├── LICENSE
└── README.md
```

## Segurança, privacidade e limitações

O projeto destina-se à observação e à pesquisa defensiva. Não estabelece conexões automáticas com redes suspeitas, não inspeciona o conteúdo das comunicações e não executa bloqueio ou interrupção ativa de conexões. Utilize os recursos de pesquisa somente em ambientes próprios ou expressamente autorizados.

Os dados de observação são mantidos localmente. Mascaramento de identificadores e pseudonimização de exportações não equivalem à anonimização irreversível nem à criptografia integral do banco. Não publique informações pessoais, credenciais, bancos privados, identificadores de redes ou artefatos de pesquisa sem autorização.

As auditorias de dependências de 13/12/2026 da versão anterior registraram riscos residuais na cadeia de desenvolvimento, apesar de não identificarem vulnerabilidades conhecidas na árvore NPM de produção e na lista Python auditada. Esses resultados não são certificação do executável. Revise novamente as dependências, os avisos e os componentes nativos antes de cada distribuição. Consulte [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Trabalhos futuros

- Ampliar as coletas em ambientes reais e controlados, com condições e equipamentos diversificados.
- Investigar referências históricas por monitoramento contínuo e sensores distribuídos.
- Avaliar a generalização em conjuntos independentes e aprimorar os critérios de elegibilidade.
- Aperfeiçoar a combinação de evidências, a explicabilidade e a confiabilidade da distribuição.

## Contexto acadêmico e autoria

| | |
| --- | --- |
| **Autor** | Patrick Peres Nicolini |
| **Orientador** | Prof. Dr. Theo Silva Lins |
| **Curso** | Engenharia de Computação |
| **Instituição** | Universidade Federal de Ouro Preto (UFOP) |
| **Unidade** | Instituto de Ciências Exatas e Aplicadas (ICEA) |
| **Trabalho** | Trabalho de Conclusão de Curso II |
| **Ano** | 2026 |

### Como citar

NICOLINI, Patrick Peres. **Detecção de Ataques Evil Twin em Redes Wi-Fi por Meio de Técnicas de Detecção de Anomalias**. Trabalho de Conclusão de Curso (Engenharia de Computação) — Universidade Federal de Ouro Preto, João Monlevade, 2026.

A referência à monografia não implica que o documento já esteja depositado em um repositório institucional.

### Referências selecionadas

- JAIN, V. et al. ETGuard: Detecting D2D attacks using wireless Evil Twins. *Computers & Security*, 2019. [DOI](https://doi.org/10.1016/j.cose.2019.02.014).
- CERQUEIRA JÚNIOR, R. L. et al. Um sistema de detecção de ataques Evil Twin com aprendizado de máquina não-supervisionado. *SBRC*, 2024. [DOI](https://doi.org/10.5753/sbrc.2024.1511).
- BANAKH, R. et al. Data mining approach for Evil Twin attack identification in Wi-Fi networks. *Data*, 2024. [DOI](https://doi.org/10.3390/data9100119).
- BANAKH, R. Machine learning-based Evil Twin attack detection and attacker position classification using an IoT sensor network in non-urban terrain. *Future Internet*, 2026. [DOI](https://doi.org/10.3390/fi18100539).
- ARP, D. et al. Dos and don’ts of machine learning in computer security. *USENIX Security*, 2022. [Publicação](https://www.usenix.org/conference/usenixsecurity22/presentation/arp).

## Licença

O código-fonte próprio e a documentação de software de titularidade do autor são disponibilizados sob a [licença MIT](LICENSE). Os componentes de terceiros permanecem sujeitos às respectivas licenças; a MIT não concede direitos de redistribuição sobre marcas, ilustrações, dados ou modelos de terceiros. Consulte [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) para os avisos e as condições de distribuição.
