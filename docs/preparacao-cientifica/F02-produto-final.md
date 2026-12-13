# F02 — Simplificação do produto final

Base: F01. O desktop usa o acesso `privileged` (MASTER_ADMIN online com AAL2) para os detalhes técnicos. O usuário comum e sessões offline usam a apresentação operacional. Não há alterações de esquema, dependências, algoritmos ou serviços remotos nesta fase.

- Visão geral: ação de navegação para varreduras, disponibilidade da análise, atividade recente e três contagens operacionais (observações não equivalem a redes únicas).
- Varreduras: preserva início, cancelamento, seleção de adaptador e monitoramento automático.
- Redes e histórico: detalhes operacionais, sinal qualitativo, BSSID mascarado conforme preferência, resultados e razões observáveis traduzidas. Escores, limiares, hashes, versões e características são exibidos apenas na apresentação privilegiada.
- Alertas e central de notificações: orientação de segurança e transições existentes, sem códigos técnicos na apresentação comum.
- Configurações: limpeza manual temporariamente ausente da apresentação comum; a apresentação administrativa mantém a ação com aviso. Não executar limpeza em perfil de pesquisa antes da F05.

A apresentação não constitui uma nova fronteira de autorização. As respostas operacionais ainda podem conter campos técnicos; a minimização no IPC/API e a proteção de exclusão de dados científicos devem ser revisadas na F05. Android não foi alterado. Não houve treinamento nem validação de hardware ou OAuth real.

Validação local: 126 testes Python aprovados, 4 ignorados (Supabase real); 20 verificações F01 e 21 verificações F02 aprovadas; TypeScript do Electron e renderer aprovado; estrutura e lockfile aprovados. Vitest não executado: falta `@rollup/rollup-linux-x64-gnu` nas dependências recuperadas do Windows. Seis testes de interação F02 adicionados para execução no ambiente Windows.

```powershell
node scripts/check_permissions_f01.cjs
node scripts/check_public_monitoring_f02.cjs
npm run typecheck:desktop
npm --workspace @etd/desktop run test:ui -- public-monitoring-f02
python -m pytest -q
```
