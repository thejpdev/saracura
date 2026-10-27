# Configurar o login (Supabase Auth e Resend)

Passo a passo para o login do painel funcionar. É feito uma vez, no painel do Supabase e no `.env`.

## 1. Chave de serviço no `.env`

O convite de pessoas e o script de cadastro de cliente precisam da chave de serviço. Ela só é usada no servidor e nunca chega ao navegador.

1. Supabase → **Project Settings → API Keys** → copie a **secret key** (`sb_secret_...`).
2. No `.env` da raiz do repositório:

```
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...
# endereço do site, usado nos links dos e-mails (em produção, o domínio)
SARACURA_SITE_URL=http://localhost:3000
```

## 2. Acesso só por convite

Supabase → **Authentication → Sign In / Providers → Email**:

- **Allow new users to sign up:** desligado. Só entra quem for convidado.
- **Confirm email:** ligado.

## 3. Endereços permitidos

Supabase → **Authentication → URL Configuration**:

- **Site URL:** `http://localhost:3000` (depois, o domínio do site)
- **Redirect URLs:** adicione `http://localhost:3000/**` (e depois `https://seu-dominio/**`)

## 4. Modelos de e-mail

Supabase → **Authentication → Emails → Templates**. Em cada um, troque o link para apontar para o Saracura. O texto pode ser este:

**Invite user** (assunto: `Convite para o painel do Saracura`)

```html
<h2>Você foi convidado para o Saracura</h2>
<p>Sua equipe da Defesa Civil adicionou você ao painel do Saracura.</p>
<p><a href="{{ .SiteURL }}/auth/confirmar?token_hash={{ .TokenHash }}&type=invite">Aceitar o convite e criar minha senha</a></p>
<p>Se não esperava este convite, ignore este e-mail.</p>
```

**Magic Link** (assunto: `Seu link de acesso ao Saracura`)

```html
<h2>Entrar no Saracura</h2>
<p><a href="{{ .SiteURL }}/auth/confirmar?token_hash={{ .TokenHash }}&type=magiclink">Entrar no painel</a></p>
<p>O link vale por 1 hora e só pode ser usado uma vez.</p>
```

**Reset Password** (assunto: `Criar uma senha nova no Saracura`)

```html
<h2>Senha nova</h2>
<p><a href="{{ .SiteURL }}/auth/confirmar?token_hash={{ .TokenHash }}&type=recovery">Criar uma senha nova</a></p>
<p>Se não pediu, ignore este e-mail: sua senha continua a mesma.</p>
```

## 5. Envio pelo Resend

Sem isso, o Supabase só manda e-mail para quem é da equipe do projeto no Supabase, e no máximo 2 por hora. Dá para testar com o seu próprio e-mail antes de configurar o Resend.

1. Crie a conta em resend.com e, em **Domains**, adicione o domínio de envio (ex.: `saracura.app`). Cadastre no DNS os registros que o Resend mostrar e espere ficar **Verified**. Sem domínio verificado, o Resend só envia para o e-mail da própria conta.
2. Em **API Keys**, crie uma chave com permissão de envio.
3. Supabase → **Authentication → Emails → SMTP Settings** → **Enable custom SMTP**:
   - Sender email: `nao-responda@seu-dominio`
   - Sender name: `Saracura`
   - Host: `smtp.resend.com`
   - Port: `465`
   - Username: `resend`
   - Password: a chave do Resend (`re_...`)
4. Supabase → **Authentication → Rate Limits**: suba o limite de e-mails por hora (ex.: 100).

## 6. Primeiro cliente

Com a migration 14 aplicada e a chave no `.env`, na raiz do repositório:

```
node apps/web/scripts/criar-cliente.mjs --nome "Defesa Civil de Itapetinga" --tipo prefeitura --municipios itapetinga-ba --admin seu@email.com
```

- `--municipios` aceita vários, separados por vírgula, com o final do endereço da página do município (`itapetinga-ba`).
- Quem ainda não tem conta recebe o convite por e-mail. Quem já tem só ganha o acesso.
- Rodar de novo com o mesmo nome não duplica nada.

Depois, o admin entra em `/entrar` e convida o resto da equipe em **Painel → Equipe**.
