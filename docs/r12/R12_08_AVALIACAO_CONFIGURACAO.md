# R12.08 — Avaliação da configuração Wi-Fi observada

Escopo: regras determinísticas no renderer desktop. As tabelas Redes e Varreduras e os detalhes avaliam protocolo, autenticação, cifra e cache já coletados pelo ETD. O mesmo cálculo é usado para USER e MASTER_ADMIN, sem IPC administrativo, novo acesso a dados, alteração de banco, treinamento, alertas, classificação científica ou publicação. Resultados oficiais existentes continuam visíveis; a ausência de modelo não é convertida em normalidade. O filtro de estado continua se referindo à análise oficial.

As regras não verificam a identidade do AP, robustez da senha, certificados empresariais, segurança de aplicações, configurações não reportadas ou todos os tipos de ataques. A classificação PROTECTED significa somente que protocolo, autenticação e cifra reportados são reconhecidos. OWE e modo de transição recebem avisos próprios. Uma observação conhecida como cache ou com atributos contraditórios não é tratada como protegida. Protocolos desconhecidos não são classificados como WEP por inferência. Os resultados R10 e de referência continuam restritos e independentes.

## Validação

Execute scripts/test_r12_08.ps1 com -ModelDirectory apontando para o candidato R10 original. Para executar o aplicativo em desenvolvimento use scripts/start_r10.ps1 com o mesmo parâmetro. Confira a lista e detalhes com ambos os perfis. Não realize ataques ou cadastros sem autorização. Os casos de teste artificiais não representam validação de ataques.

## Empacotamento

A opção -BuildInstaller usa o pipeline acadêmico existente, inclusive autoteste numérico do backend congelado e smoke HTTP. A R12.07 teve WinError 4551 antes do autoteste, portanto não existe evidência de instalador R12.07 ou R12.08 aprovado. O instalador precisa ser gerado em ambiente Windows autorizado que permita a execução do backend; assinatura confiável dos binários antes do autoteste pode ser necessária. -AllowUnsigned somente autoriza o build acadêmico sem assinatura, não contorna a política Windows. Não desabilite proteções nem pule o autoteste. O backup R11 permanece preservado. Após gerar, valide instalador, login, coleta, classificação e segregação de perfis.
