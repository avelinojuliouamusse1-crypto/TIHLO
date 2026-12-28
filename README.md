# TIHLO · Business Decision Intelligence

Avaliador de ideias de negócio para Moçambique. Dá uma nota de **Dificuldade** e de **Potencial** (0–100%), coloca a ideia num de 4 quadrantes e mostra a análise da IA, o plano com números e um relatório em PDF. Em português e inglês.

- Aplicação web responsiva: computador, tablet e telemóvel (Android e iPhone). Pode ser instalada no ecrã inicial.
- **Experimentar primeiro, registar depois**: sem conta faz algumas análises por dia. Com conta grátis guarda o histórico na nuvem, gera o plano e o PDF e continua noutro aparelho.

## Como está feito

| Parte | Onde | O quê |
| --- | --- | --- |
| Página | `index.html`, `i18n-en.js` | A app inteira (HTML, CSS e JS) e o dicionário inglês |
| IA | `lib/core.js` | O servidor da IA (Gemini ou Groq, grátis) e o contador diário. As chaves nunca vão para a página |
| Cloudflare | `functions/` (Pages), `worker.js` + `wrangler.jsonc` (Workers) | As rotas `/api/config` e `/api/analyze` no Cloudflare |
| Vercel | `api/` | As mesmas rotas no Vercel, com o Claude (pago) como opção |
| Configuração | `api/config.js` | Diz à página se a IA e as contas estão ligadas |
| Contas e histórico | Supabase | Login por e-mail e a tabela `analyses`. Cada pessoa só vê as suas análises |
| Base de dados | `supabase/schema.sql` | Tabelas, regras de acesso e o contador diário |
| Telemóvel | `manifest.webmanifest`, `sw.js`, `icons/` | Instalar no ecrã inicial e abrir com rede fraca |

## Pôr no ar (cerca de 20 minutos, tudo grátis)

### 1. Supabase (contas e histórico)
1. Crie conta em https://supabase.com e um projeto novo (região mais perto: Europa ou África do Sul).
2. Abra **SQL Editor**, cole todo o conteúdo de `supabase/schema.sql` e prima **Run**.
3. Em **Authentication → URL Configuration**, ponha em *Site URL* o endereço do site (o do Vercel, passo 3).
4. Em **Project Settings → API** copie: *Project URL*, a chave *anon public* e a chave *service_role* (secreta).

### 2. Chave da IA grátis
**Google Gemini** (recomendado):
1. Entre em https://aistudio.google.com com uma conta Google.
2. Clique em **Get API key → Create API key** e copie a chave.
3. **Não ative a faturação (billing)**: assim nunca há custos; no limite do dia a IA só pára até ao dia seguinte.

**Groq** (reserva, também grátis):
1. Entre em https://console.groq.com e crie conta.
2. Em **API Keys → Create API Key**, copie a chave.

Basta uma das duas. Com as duas, quando o Gemini atingir o limite do dia, o Groq responde.
No plano grátis do Gemini, o Google pode usar os textos para melhorar os produtos dele: avise que não se escrevam dados pessoais.

### 3. Cloudflare (o site)
O repositório já está ligado ao Cloudflare: cada `git push` publica sozinho.

**Pôr a chave da IA**
1. Entre em https://dash.cloudflare.com.
2. No menu da esquerda: **Workers & Pages** (em alguns painéis: **Compute → Workers & Pages**). Clique no projeto **tihlo**.
3. Separador **Settings**, depois:
   - projeto **Pages**: **Variables and Secrets** (ou *Environment variables*), em **Production**;
   - projeto **Worker**: **Variables and Secrets**.
4. **Add** → tipo **Secret** → nome `GEMINI_API_KEY` → cole a chave → **Save** (ou **Deploy**).
5. Publique de novo para a chave entrar:
   - Pages: **Deployments** → na publicação de cima, **⋯ → Retry deployment**;
   - Worker: ao guardar já publica; se não, **Deployments → Deploy** ou um novo `git push`.

Teste: abra `https://<o-seu-site>/api/config`. Deve aparecer `"ai":true`.

**Definições de build** (Settings → Build), se pedir: *Build command* vazio, *Build output directory* `/` (Pages) ou nada (Worker).

As outras variáveis (Supabase, `IP_SALT`, `GROQ_API_KEY`) põem-se no mesmo sítio, com os mesmos nomes da tabela abaixo. O Claude pago só funciona na versão Vercel.

### 3b. Vercel (alternativa ao Cloudflare)
1. Crie conta em https://vercel.com com o GitHub e faça **Add New → Project → Import** deste repositório.
2. Em **Environment Variables** ponha:

| Nome | Valor |
| --- | --- |
| `GEMINI_API_KEY` | a chave do Google AI Studio |
| `GROQ_API_KEY` | a chave do Groq (opcional, reserva) |
| `SUPABASE_URL` | Project URL do Supabase |
| `SUPABASE_ANON_KEY` | chave *anon public* |
| `SUPABASE_SERVICE_ROLE_KEY` | chave *service_role* (nunca a ponha na página nem no GitHub) |
| `IP_SALT` | um texto qualquer, só seu |

Opcionais: `ANTHROPIC_API_KEY` (Claude, pago), `AI_PROVIDERS` (ordem, por omissão `gemini,groq,claude`), `GEMINI_MODEL` / `GROQ_MODEL` (vazio = o servidor escolhe sozinho o modelo grátis atual), `AI_ROUNDS` (1 nos modelos grátis, 3 no Claude), `ANON_DAILY_CALLS` (9 por dia sem conta), `USER_DAILY_CALLS` (150).

**Depois de mudar uma variável no Vercel, faça Deployments → ⋯ → Redeploy**: as variáveis só entram numa publicação nova.

3. Prima **Deploy**. O endereço fica algo como `tihlo.vercel.app` (no Cloudflare, `tihlo.pages.dev` ou `tihlo.<nome>.workers.dev`). Volte ao passo 1.3 e ponha este endereço no Supabase.

Cada `git push` para `main` publica a nova versão sozinho.

## Testar no computador

```
npm install
copy .env.example .env   (e preencha)
npm run dev
```

Abre em http://localhost:3000.

## Notas
- **Modelo**: com o Gemini ou o Groq não há custos nem se gastam os seus créditos da Claude. Cada análise faz 1 pedido. Se quiser mais qualidade, ponha `ANTHROPIC_API_KEY` (pago): o Claude Opus 5.5 faz 3 rodadas por análise e, se recusar um pedido, a Anthropic responde com outro modelo.
- **"A IA ainda não está configurada no servidor"**: falta a chave no Cloudflare (ou no Vercel), a chave está errada, ou não publicou de novo depois de a pôr. Abra `/api/config` no site: `"ai":false` = a chave não chegou. Os detalhes aparecem nos registos (Cloudflare: o projeto → **Logs** / *Real-time logs*; Vercel: **Logs**), nas linhas `[IA]`.
- **Supabase**: em Authentication → Sign In / Providers → Email, deixe *Confirm email* ligado, para evitar contas falsas.
- **Dentro do Claude** a mesma `index.html` continua a funcionar como artifact: usa a IA do Claude e esconde o login.
- **Segredos**: o `.env` está no `.gitignore`. Só `.env.example`, sem valores, vai para o GitHub.

## Contador de uso

`/api/uso` mostra aberturas, aparelhos novos, análises e tempo médio da IA, por dia e por link enviado (`/?de=etiqueta`).
Não guarda nomes, IP nem ideias. Abre com o segredo `PAINEL_KEY` (8 ou mais caracteres), criado no painel do Cloudflare.
Testes: `node tools/test-stream.mjs` (contínuo, contador, limite por ligação) e `node tools/test-api.mjs`.

## Regras da decisão
Contas, prova de vendas e critérios sem dados: `node tools/test-contas.mjs`. Respostas da IA mal formadas: `node tools/test-corte.mjs`.

Os dados oficiais (inflação, juro, ISPC, salário mínimo) estão na lista `OFI` e `SAL` do `index.html`, com data e fonte. Não se atualizam sozinhos: passado o prazo `vale`, a página avisa que o dado é antigo. Rever a cada 3 meses.

Os cabeçalhos de segurança estão em `_headers` (só Cloudflare).

## App Android
`node android/construir.mjs` faz `TIHLO.apk` com o JDK e o Android SDK, sem Gradle. A app abre pela cópia guardada no telemóvel e recebe sozinha as mudanças do site (procura-as no máximo de 6 em 6 horas e valem na abertura seguinte); só a IA precisa de rede. É preciso um APK novo, com `VERSAO` mais alta, apenas quando muda algo em `android/`.
A pasta `android/chave/` não vai para o GitHub. Guarde uma cópia: sem ela, os telemóveis não aceitam atualizações da app. Testes: `node tools/test-apk.mjs`.
