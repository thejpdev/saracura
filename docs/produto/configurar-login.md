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

### Valores usados neste guia

Tudo abaixo depende só destes quatro valores. Para trocar de domínio depois, refaça os passos com os valores novos.

| Valor | Agora | O que é |
|---|---|---|
| Domínio de envio | `saracura.zetabyte.company` | subdomínio verificado no Resend |
| Remetente | `nao-responda@saracura.zetabyte.company` | quem aparece como "De" |
| Nome do remetente | `Saracura` | |
| Endereço do site | `http://localhost:3000` (depois, ex.: `https://saracura.zetabyte.company`) | vai nos links dos e-mails |

**Por que um subdomínio:** e-mail automático (convite, alerta) com problema de entrega não afeta a reputação do `zetabyte.company`, que é o e-mail da empresa. O mesmo subdomínio pode receber o site depois: os registros do Resend (`send.` e `resend._domainkey.`) não conflitam com o endereço do site.

### Passo a passo

1. **Resend → Domains → Add Domain:** `saracura.zetabyte.company`, região São Paulo (sa-east-1) se aparecer.
2. **No DNS do `zetabyte.company`** (onde o domínio é gerenciado), crie os registros que o Resend mostrar. Normalmente são um MX e um TXT (SPF) em `send.saracura` e um TXT (DKIM) em `resend._domainkey.saracura`. Recomendado também um TXT `_dmarc.saracura` com `v=DMARC1; p=none;`. Espere o domínio ficar **Verified**.
3. **Resend → API Keys → Create:** permissão "Sending access", restrita ao domínio `saracura.zetabyte.company`.
4. **Supabase → Authentication → Emails → SMTP Settings → Enable custom SMTP:**
   - Sender email: `nao-responda@saracura.zetabyte.company`
   - Sender name: `Saracura`
   - Host: `smtp.resend.com`
   - Port: `465`
   - Username: `resend`
   - Password: a chave do Resend (`re_...`)
5. **Supabase → Authentication → Rate Limits:** suba o limite de e-mails por hora (ex.: 100).
6. **No `.env`** (usado pelos alertas por e-mail da fase 2, que o próprio Saracura vai enviar):

```
RESEND_API_KEY=re_...
SARACURA_EMAIL_FROM="Saracura <nao-responda@saracura.zetabyte.company>"
```

Para testar: em `/entrar`, peça um link de acesso com o seu e-mail e confira se chega de `nao-responda@saracura.zetabyte.company`, sem cair no spam.

### Trocar de domínio depois

Adicione e verifique o domínio novo no Resend (passos 1 e 2), troque o remetente no SMTP do Supabase (passo 4) e no `SARACURA_EMAIL_FROM`, e atualize o endereço do site em **URL Configuration** e no `SARACURA_SITE_URL`. Os modelos de e-mail usam `{{ .SiteURL }}`, então não mudam.

## 6. Primeiro cliente

Com a migration 14 aplicada e a chave no `.env`, na raiz do repositório:

```
node apps/web/scripts/criar-cliente.mjs --nome "Defesa Civil de Itapetinga" --tipo prefeitura --municipios itapetinga-ba --admin seu@email.com
```

- `--municipios` aceita vários, separados por vírgula, com o final do endereço da página do município (`itapetinga-ba`).
- Quem ainda não tem conta recebe o convite por e-mail. Quem já tem só ganha o acesso.
- Rodar de novo com o mesmo nome não duplica nada.

Depois, o admin entra em `/entrar` e convida o resto da equipe em **Painel → Equipe**.
