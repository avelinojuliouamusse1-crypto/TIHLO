# TIHLO · Business Decision Intelligence

Avaliador de ideias de negócio para Moçambique. Dá uma nota de **Dificuldade** e de **Potencial** (0–100%), coloca a ideia num de 4 quadrantes e mostra a análise da IA, o plano com números e um relatório em PDF. Em português e inglês.

- Aplicação web responsiva: computador, tablet e telemóvel (Android e iPhone). Pode ser instalada no ecrã inicial.
- **Experimentar primeiro, registar depois**: sem conta faz algumas análises por dia. Com conta grátis guarda o histórico na nuvem, gera o plano e o PDF e continua noutro aparelho.

## Como está feito

| Parte | Onde | O quê |
| --- | --- | --- |
| Página | `index.html`, `i18n-en.js` | A app inteira (HTML, CSS e JS) e o dicionário inglês |
| IA | `api/analyze.js` | Função de servidor que chama o Claude com a sua chave. A chave nunca vai para a página |
| Configuração | `api/config.js` | Diz à página se a IA e as contas estão ligadas |
| Contas e histórico | Supabase | Login por e-mail e a tabela `analyses`. Cada pessoa só vê as suas análises |
| Base de dados | `supabase/schema.sql` | Tabelas, regras de acesso e o contador diário |
| Telemóvel | `manifest.webmanifest`, `sw.js`, `icons/` | Instalar no ecrã inicial e abrir com rede fraca |

## Pôr no ar (cerca de 20 minutos, tudo grátis menos a IA)

### 1. Supabase (contas e histórico)
1. Crie conta em https://supabase.com e um projeto novo (região mais perto: Europa ou África do Sul).
2. Abra **SQL Editor**, cole todo o conteúdo de `supabase/schema.sql` e prima **Run**.
3. Em **Authentication → URL Configuration**, ponha em *Site URL* o endereço do site (o do Vercel, passo 3).
4. Em **Project Settings → API** copie: *Project URL*, a chave *anon public* e a chave *service_role* (secreta).

### 2. Chave da Anthropic (a IA)
Crie a chave em https://console.anthropic.com (**API Keys**) e ponha crédito na conta. Cada análise faz 3 pedidos.

### 3. Vercel (o site)
1. Crie conta em https://vercel.com com o GitHub e faça **Add New → Project → Import** deste repositório.
2. Em **Environment Variables** ponha:

| Nome | Valor |
| --- | --- |
| `ANTHROPIC_API_KEY` | a chave da Anthropic |
| `SUPABASE_URL` | Project URL do Supabase |
| `SUPABASE_ANON_KEY` | chave *anon public* |
| `SUPABASE_SERVICE_ROLE_KEY` | chave *service_role* (nunca a ponha na página nem no GitHub) |
| `IP_SALT` | um texto qualquer, só seu |

Opcionais: `TIHLO_MODEL` (por omissão `claude-opus-5-5`), `ANON_DAILY_CALLS` (9 = 3 análises sem conta por dia), `USER_DAILY_CALLS` (150).

3. Prima **Deploy**. O endereço fica algo como `tihlo.vercel.app`. Volte ao passo 1.3 e ponha este endereço no Supabase.

Cada `git push` para `main` publica a nova versão sozinho.

## Testar no computador

```
npm install
copy .env.example .env   (e preencha)
npm run dev
```

Abre em http://localhost:3000.

## Notas
- **Modelo**: usa o Claude Opus 5.5. Se a Anthropic recusar um pedido por segurança, o servidor tenta logo outro modelo (recurso automático do lado da Anthropic), para a pessoa não ficar sem resposta. Para gastar menos pode pôr `TIHLO_MODEL=claude-haiku-5-5`, com análises menos finas.
- **Dentro do Claude** a mesma `index.html` continua a funcionar como artifact: usa a IA do Claude e esconde o login.
- **Segredos**: o `.env` está no `.gitignore`. Só `.env.example`, sem valores, vai para o GitHub.
