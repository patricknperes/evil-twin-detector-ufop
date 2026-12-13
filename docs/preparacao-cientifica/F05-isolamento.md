# F05 — Segurança e isolamento

- Limpeza manual: transação `BEGIN IMMEDIATE`; preserva todos os scans `PERIODIC` de qualquer perfil que tenha sessões científicas (inclusive canceladas/ativas) e IDs gravados nos snapshots, independentemente da origem. Retenção conservadora; não apaga dados de exportação, laboratório ou modelos. Perfis sem sessões podem limpar scans antigos conforme preferências. Não é backup nem proteção contra edição direta do banco pelo dono do SO.
- API desktop: rotas operacionais compartilham um formato de resposta compatível com o renderer (campos técnicos nulos/vazios), com projeção após validação do contrato de domínio. O contrato científico continua íntegro no armazenamento. Somente grant administrativo válido libera detalhes completos nas rotas compartilhadas; o Electron solicita grant remoto por chamada quando o papel/MFA previamente consultados indicam administração. A chave operacional não permite ingestão HTTP direta em runtime por conta; o scanner nativo usa repositórios locais. BSSID, SSID e campos de conectividade continuam operacionais; máscara de BSSID é apresentação, não anonimização. O histórico do próprio perfil ainda pode conter scans vinculados à pesquisa, em visão operacional reduzida.
- Produção desktop: modelo exclusivamente embutido no backend congelado; nunca usa pin do perfil. `stage_production_model.py` exige release científica local revisada, digest do manifesto verificado pelo operador e compatibilidade da plataforma; inclui somente modelo, scaler, manifesto, schema, proveniência mínima e inventário. O digest do inventário é embutido em módulo do executável PyInstaller. A API congelada bloqueia coleta, laboratório e ingestão direta, mesmo com autorização administrativa. Scripts/módulos de treinamento e avaliação são excluídos na configuração de empacotamento. Não há distribuição remota ou atualização automática nesta fase. O pacote depende de instalação confiável/assinada e proteção do SO; não é defesa contra quem consegue substituir o executável ou modificar a própria instalação. Joblib permanece restrito a artefatos locais revisados, nunca a uploads arbitrários.

## Validação

`node scripts/check_isolation_f05.cjs` e `python -m pytest -q`. O teste científico sintético F04 agora inclui staging, carregamento em novo perfil, recusa de adulteração e ignorância do pin local. A simulação não substitui um build PyInstaller/Electron real nem valida ataques reais.

## Distribuição após o experimento

Na máquina Windows que revisou a release, com dependências de build e assinatura configuradas, executar:

```powershell
python scripts/build_release.py --target windows --desktop-release "C:\CAMINHO\RELEASE_REVISADA" --expected-manifest-sha256 "DIGEST_VERIFICADO_DE_64_HEXADECIMAIS"
```

Sem parâmetros de modelo, o instalador continua com detecção indisponível. Não copiar modelos ou referências experimentais para perfis comuns. A inferência atual exige referência aprovada por rede/contexto local; a instalação do modelo não garante cobertura em uma conta nova. Definir provisionamento controlado de referências operacionais antes da coleta oficial e validar na F07; não aprovar redes desconhecidas automaticamente. Android, OAuth real, instalador real e assinatura permanecem pendentes. Nenhum dado/modelo real ou chave foi incluído nesta atualização.
