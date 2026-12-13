# Avisos de terceiros — Evil Twin Detector

## Escopo

A licença MIT na raiz do repositório refere-se ao código e à documentação de software próprios para os quais o titular possui direitos de licenciamento. Não substitui os termos de componentes de terceiros nem concede licença sobre marcas, logotipos, ilustrações, datasets, modelos ou materiais institucionais. Preserve os avisos originais em qualquer redistribuição.

## Inventário de referência (13/12/2026)

O inventário local registrou 487 pacotes NPM instalados (40 não classificados como desenvolvimento no lockfile), 49 distribuições Python e 11 arquivos de aviso localizados na árvore empacotada. Trata-se de um inventário do ambiente, não de uma lista exata de componentes do executável nem de uma aprovação jurídica.

O arquivo de revisão `ETD_Avisos_Terceiros_1.0.0_REVISAR.zip` reúne 557 textos de licença e avisos coletados, além de inventário e relação de pendências. SHA-256 desse arquivo de revisão: `0aa8b885c6dbd2f660fc88540eaaa5b5297a0c6fb49ef71aaec0f11e1ef98ec5`.

Artefato associado: `Evil Twin Detector-1.0.0-win-x64.exe`, 209169177 bytes; SHA-256 `18c5b566a6741f05818e4de6a324b367517ed97b828084baf7579bae7ebf23e4`. Instalador sem assinatura digital, de avaliação acadêmica.

## Componentes e condições a conferir

| Componente | Versão do inventário | Referência |
| --- | --- | --- |
| Electron | 45.5.0 | MIT; preservar `LICENSE.electron.txt` e `LICENSES.chromium.html` da distribuição efetiva. |
| Fontes Geist e Geist Mono | 5.3.0 (pacotes Fontsource) | OFL-1.1; preservar os textos originais de ambas as fontes. |
| NumPy | 2.3.5 | Preservar o texto original e avisos das bibliotecas nativas. |
| SciPy | 1.17.0 | Preservar o texto original e avisos das bibliotecas nativas. |
| scikit-learn | 1.8.0 | BSD-3-Clause e avisos de terceiros. |
| certifi | 2026.11.20 | MPL-2.0; verificar inclusão no binário e disponibilização da fonte correspondente, quando aplicável. |
| PyInstaller | 6.22.3 | GPL com exceção de empacotamento; conferir termos do bootloader e materiais distribuídos. |
| @radix-ui/react-compose-refs | 1.1.2 | MIT nos metadados; recuperar o texto de licença da revisão exata do pacote. |

As licenças coletadas de NumPy e SciPy incluem referências a OpenBLAS, LAPACK e bibliotecas de runtime GCC sob GPL-3.0-or-later com GCC Runtime Library Exception 3.1. A exceção de runtime não dispensa verificar as obrigações aplicáveis à redistribuição das próprias bibliotecas. Identificar as versões e os materiais de código-fonte correspondentes aos binários efetivamente incluídos. Conferir também Python, DLLs e NSIS.

Referências: https://opensource.org/license/mit ; https://www.mozilla.org/en-US/MPL/2.0/ ; https://github.com/radix-ui/primitives/blob/main/LICENSE .

## Estado da distribuição

A escolha da MIT para o código próprio não conclui a conformidade do instalador. Antes da distribuição pública, confirmar os direitos sobre os recursos e o conjunto efetivamente empacotado; completar os avisos ausentes e disponibilizar o código-fonte correspondente onde exigido pelas licenças. A documentação de revisão local não equivale ao conjunto final de avisos a entregar aos destinatários. Os dados e modelos privados não estão licenciados por este documento.

## Registro do instalador 1.0.1

- Artefato: Evil Twin Detector-1.0.1-win-x64.exe
- Tamanho: 209170875 bytes
- SHA-256: 287850e42c66884b7b85746fc88f4729683f440fc202bf7d3dbad294b34dac83
- Assinatura digital: ausente.
- Integridade: verificada localmente.
- Teste de instalação: confirmado pelo autor.

O inventário anterior permanece como referência histórica.
A revisão das licenças da nova distribuição permanece pendente.
