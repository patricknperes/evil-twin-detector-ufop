# F06 — Autenticação e Google OAuth (desktop)

Código preparado; configuração e testes reais pendentes. Use um projeto Supabase de teste primeiro. Não execute coleta nem treinamento.

## Google Cloud e Supabase

1. Abra https://console.cloud.google.com/auth/ e selecione/crie o projeto ETD. Configure Branding, Audience (External se contas externas forem necessárias; Testing e contas autorizadas durante o teste), e Data Access para identidade básica (openid, email, profile).
2. Clients > Create client > Web application. O Supabase, não o Electron, recebe o callback do Google. Em Authorized redirect URIs, cole exatamente o callback mostrado pelo painel Supabase para Google: normalmente `https://PROJECT_REF.supabase.co/auth/v1/callback`. Não use o esquema eviltd no Google Cloud.
3. Em https://supabase.com/dashboard, Authentication > Sign In / Providers > Google, habilite o provedor e configure Client ID e Client Secret. O secret permanece no painel Supabase, nunca no aplicativo ou no chat.
4. Authentication > URL Configuration: adicione `eviltd://auth/callback**` à lista de redirects. O curinga é necessário porque a aplicação inclui nonce dinâmico; o cliente valida esquema, host, caminho, nonce e PKCE. Não use um curinga global. Mantenha o Site URL legítimo do seu projeto; verifique os links de e-mail no desktop.
5. Confirme que Email está habilitado, confirmações de e-mail ativas, senha mínima de 12 caracteres e SMTP/rate limits configurados. Os templates devem manter o fluxo ConfirmationURL padrão compatível com PKCE e não encaminhar tokens de acesso diretamente. Abra os links de cadastro e recuperação no mesmo dispositivo que solicitou o fluxo, em até 60 minutos.

Referências oficiais: https://supabase.com/docs/guides/auth/social-sign-in/auth-google ; https://supabase.com/docs/guides/auth/redirect-urls ; https://supabase.com/docs/guides/auth/sessions/pkce-flow .

## Função administrativa

O código de `infra/supabase/functions/etd-admin/index.ts` já contém `local.authorize`. A versão remota anterior pode não contê-lo. Não desabilite a verificação de JWT para contornar erros sem investigar. A função valida getUser, getClaims, papel no banco e AAL2. Não copie a service key para o cliente.

CLI a partir da raiz (confira versão e projeto; CLI v3):

```powershell
supabase --version
supabase login
supabase --workdir infra link --project-ref SEU_PROJECT_REF
supabase --workdir infra migration list --remote
supabase --workdir infra db push --remote --dry-run
# Apenas se a migration estiver pendente e o plano for correto:
supabase --workdir infra db push --remote
supabase --workdir infra functions deploy etd-admin
```

CLI v2 usa `--linked` no lugar de `--remote` para comandos de banco. Confirme o destino antes de autorizar qualquer escrita. Se as tabelas foram criadas manualmente, não reaplique a migration cegamente: reconcilie o histórico primeiro. Não use --yes automático. Preserve os segredos e origens autorizadas existentes; para Electron main, não há Origin de navegador. Se usar Android, valide as origens configuradas separadamente.

## Iniciar desktop Windows

```powershell
$env:ETD_SUPABASE_URL = Read-Host 'URL HTTPS do projeto Supabase'
$env:ETD_SUPABASE_PUBLISHABLE_KEY = Read-Host 'Publishable key (publica)'
node scripts/check_authentication_f06.cjs
npm run typecheck:desktop
npm run dev:desktop
```

Use `sb_publishable_...` ou a chave JWT anon legada; service_role/secret são rejeitadas. As variáveis valem para esta sessão do PowerShell. No aplicativo instalado, configure `public-config.v1.json` no diretório userData do Electron, usando `release/public-config.example.json` como modelo. A F06 usa a mesma origem de configuração para o cliente e a URL OAuth. A troca de projeto exige nova validação online; o cache antigo não autoriza uso offline.

## Primeiro administrador (somente se não existir)

Entre com uma conta normal; em Conta e segurança, cadastre e verifique TOTP. Em Authentication > Users copie o UUID da conta confirmada, sem divulgar o QR, OTP ou tokens. Use `infra/supabase/bootstrap_master.sql` em psql administrativo, conforme comentário no arquivo, ou a variante `bootstrap_master_dashboard.sql` no SQL Editor após substituir o UUID de exemplo. O script exige conta confirmada, TOTP verificado e ausência de outro master. Se já existe MASTER_ADMIN, não execute bootstrap novamente. Revalide a sessão e MFA; o papel vem do banco, não de dados Google ou metadata editável.

## Critérios manuais de aceite (ainda não executados)

- Cadastro + confirmação, login por senha, recuperação de senha (inclusive fechar/reabrir antes de definir a senha), logout e retorno ao login.
- Google com conta autorizada, cancelar consentimento, iniciar de novo, retorno com app aberto e app fechado; testar nonce inválido/expirado, retorno duplicado, navegador indisponível.
- USER com e sem MFA: laboratório bloqueado; MASTER_ADMIN aal1 bloqueado; MASTER_ADMIN aal2 autorizado. Teste a nova Edge Function, inclusive local.authorize com science.
- Offline: somente sessão local previamente verificada por até 12h, nenhum acesso administrativo. Reconectar e confirmar atualização de sessão; logout offline deve limpar estado local. Revogação remota não é instantânea para tokens já emitidos.
- Troca de conta, isolamento de históricos, reabertura do serviço após recuperação de senha. Não use contas reais de produção nos testes de integração que leem tokens.

Teste opcional remoto: `tests/integration/test_supabase_admin_phase09.py` documenta variáveis para contas de teste. Não cole JWTs em conversa/logs.

Limitações: SDK e armazenamento simulados no teste Node, não valida o navegador, Windows, Supabase, Google ou SMTP. Android não recebeu as mesmas correções nesta fase. A F07 deve validar o fluxo completo, incluindo perfil novo, adaptador e ausência do modelo. Nenhum segredo, conta ou modelo está incluído.
