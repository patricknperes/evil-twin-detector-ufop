# R11.05.02a — Correção de identidade dos painéis

Evidência Windows: duas instâncias visíveis do painel cadastral após instalar a R11.05.02.
O ScanPage tinha uma chamada JSX por painel, mas ambas usavam `key={selectedInterface}`
como irmãos. Chaves duplicadas violam a identidade de reconciliação React e podem deixar
instâncias duplicadas durante atualizações. A relação causal com a duplicação observada
é provável; confirmar mediante reprodução e teste no Windows.

Correção: prefixar as chaves por tipo de painel, preservando a reinicialização quando
mudar o adaptador. Nenhuma alteração em backend, modelo, dados, alertas, permissões
ou política de análise experimental. Não se trata de aprovação científica.

O novo teste monta a página com ambos os painéis reais, verifica unicidade dos títulos,
ausência de aviso de chaves duplicadas, uma consulta inicial e por ciclo por painel,
continuidade após atualizar a página, reinicialização e interrupção das consultas ao
trocar de adaptador, e ausência de ambos os painéis para perfil comum.

Validação nesta cópia: inspeção do código e transpilação sintática; testes Vitest,
typecheck completo e build devem ser executados no Windows. Não requer nova execução
Python porque o patch modifica apenas renderer, teste, script e documentação.

Aceite prático: fechar todas as janelas ETD, aplicar patch, executar script de testes,
reiniciar, abrir Varreduras, verificar uma seção de cada tipo, atualizar e confirmar
que não duplicam. Ativar cada acompanhamento apenas quando autorizado; conferir
uma varredura periódica e o reaproveitamento de resultados. Desativar os controles
separadamente ao terminar. Não usar dados lacrados nem alterar referências para o teste.
