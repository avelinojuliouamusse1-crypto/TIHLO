// TIHLO · contador de uso, sem dados pessoais: não guarda IP, nome nem o texto da ideia.
// Um só Durable Object soma, por dia: aberturas, aparelhos novos, análises, erros e tempo da IA.
// "de" é a etiqueta que o dono põe no link que envia (…/?de=grupo-xitique).
const today = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10); // hora de Maputo
export const tag = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9-]/g, '').slice(0, 24);

export class Contador {
  constructor(ctx) { this.st = ctx.storage; this.ips = new Map(); }
  async fetch(req) {
    const m = await req.json();
    // Trava abusos: 40 análises em 10 minutos por ligação. Só em memória, nunca gravado.
    // O número é largo porque nos dados móveis muitas pessoas saem pelo mesmo endereço.
    if (m.t === 'limite') {
      const j = Math.floor(Date.now() / 600e3);
      if (this.j !== j) { this.j = j; this.ips.clear(); }
      const n = (this.ips.get(m.ip) || 0) + 1; this.ips.set(m.ip, n);
      return Response.json({ cheio: n > 40 });
    }
    if (m.t === 'ler') {
      const days = [...(await this.st.list({ prefix: 'd:', reverse: true, limit: 60 }))].map(([k, v]) => ({ dia: k.slice(2), ...v }));
      return Response.json({ days, links: (await this.st.get('links')) || {} });
    }
    // trava as tentativas de adivinhar a palavra-passe: 10 por hora
    if (m.t === 'falhou' || m.t === 'trava') {
      const h = Math.floor(Date.now() / 3600e3), f = (await this.st.get('falhas')) || { h, n: 0 };
      if (f.h !== h) { f.h = h; f.n = 0; }
      if (m.t === 'falhou') { f.n++; await this.st.put('falhas', f); }
      return Response.json({ travado: f.n >= 10 });
    }
    const k = 'd:' + today(), d = (await this.st.get(k)) || { abrir: 0, novo: 0, analise: 0, erro: 0, ms: 0 };
    if (m.t === 'abrir') { d.abrir++; if (m.novo) d.novo++; }
    if (m.t === 'analise') { d.analise++; d.ms += m.ms || 0; }
    if (m.t === 'erro') d.erro++;
    await this.st.put(k, d);
    const de = tag(m.de);
    if (de) {
      const L = (await this.st.get('links')) || {};
      if (L[de] || Object.keys(L).length < 200) {
        const x = L[de] || (L[de] = { abrir: 0, novo: 0, analise: 0 });
        if (m.t === 'abrir') { x.abrir++; if (m.novo) x.novo++; }
        if (m.t === 'analise') x.analise++;
        x.ult = new Date().toISOString();
        await this.st.put('links', L);
      }
    }
    return Response.json({ ok: true });
  }
}

const send = (env, m) => env.USO.get(env.USO.idFromName('uso')).fetch('https://uso/', { method: 'POST', body: JSON.stringify(m) });
// Conta sem atrasar a resposta; uma falha aqui nunca estraga a página.
export function count(env, ctx, m) {
  if (!env.USO) return;
  const p = send(env, m).catch((e) => console.error('uso', e?.message));
  ctx?.waitUntil?.(p);
}

// Se o contador falhar ou demorar mais de 0,6 s, deixa passar: a segurança nunca para o serviço.
export async function limited(env, ip) {
  if (!env.USO || !ip) return false;
  const r = send(env, { t: 'limite', ip }).then((x) => x.json()).then((x) => !!x.cheio).catch(() => false);
  return Promise.race([r, new Promise((ok) => setTimeout(() => ok(false), 600))]);
}

const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].join();
export async function panel(request, env) {
  if (request.method !== 'POST') return new Response(PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Frame-Options': 'DENY' } });
  const out = (s, b) => Response.json(b, { status: s, headers: { 'Cache-Control': 'no-store' } });
  const key = String(env.PAINEL_KEY || '').trim();
  if (!env.USO || key.length < 8) return out(503, { code: 'sem_chave' });
  if ((await (await send(env, { t: 'trava' })).json()).travado) return out(429, { code: 'travado' });
  const { chave } = await request.json().catch(() => ({}));
  if ((await sha(String(chave || '').trim())) !== (await sha(key))) { await send(env, { t: 'falhou' }); return out(401, { code: 'errada' }); }
  return out(200, await (await send(env, { t: 'ler' })).json());
}

const PAGE = `<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TIHLO · Uso</title><style>
body{font:15px/1.5 system-ui,sans-serif;background:#f3f4fb;color:#23263b;margin:0;padding:24px 16px}main{max-width:820px;margin:auto}h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:26px 0 8px}p{color:#5d637c;margin:0 0 14px}
form{display:flex;gap:8px;flex-wrap:wrap}input,button{font:inherit;min-height:44px;border-radius:12px;border:1px solid #cfd3e4;padding:0 14px}input{flex:1;min-width:200px;background:#fff}button{background:#0b5cd0;color:#fff;border:0;cursor:pointer}
.k{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}.k div{background:#fff;border-radius:14px;padding:14px}.k b{display:block;font-size:26px}.k span{color:#5d637c;font-size:13px}
.w{overflow-x:auto;background:#fff;border-radius:14px}table{border-collapse:collapse;width:100%}th,td{padding:9px 12px;text-align:right;border-bottom:1px solid #eceef6;white-space:nowrap}th:first-child,td:first-child{text-align:left}th{font-size:13px;color:#5d637c}</style></head><body><main>
<h1>Uso do TIHLO</h1><p>Contagens, sem nomes nem ideias. Um aparelho novo é um telemóvel ou computador que abriu o site pela primeira vez.</p>
<form id="f"><input id="c" type="password" autocomplete="current-password" placeholder="Palavra-passe do painel" aria-label="Palavra-passe do painel" required><button>Ver</button></form><p id="m" role="status"></p><div id="r"></div></main><script>
const E={sem_chave:'Falta criar a palavra-passe: no Cloudflare, junte o segredo PAINEL_KEY com 8 ou mais caracteres.',errada:'Palavra-passe errada.',travado:'Muitas tentativas. Tente daqui a uma hora.'};
const $=i=>document.getElementById(i),tab=(h,r)=>'<div class="w"><table><tr>'+h.map(x=>'<th>'+x+'</th>').join('')+'</tr>'+r.map(l=>'<tr>'+l.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</table></div>';
$('f').onsubmit=async e=>{e.preventDefault();$('m').textContent='A abrir…';let r,j;try{r=await fetch('/api/uso',{method:'POST',body:JSON.stringify({chave:$('c').value})});j=await r.json()}catch(x){$('m').textContent='Sem ligação.';return}
if(!r.ok){$('m').textContent=E[j.code]||'Erro.';return}$('m').textContent='';$('f').hidden=true;const S=k=>j.days.reduce((a,d)=>a+(d[k]||0),0),seg=(ms,n)=>n?(ms/n/1000).toFixed(1).replace('.',',')+' s':'—';
$('r').innerHTML='<div class="k"><div><b>'+S('novo')+'</b><span>aparelhos novos</span></div><div><b>'+S('abrir')+'</b><span>aberturas</span></div><div><b>'+S('analise')+'</b><span>análises com IA</span></div><div><b>'+seg(S('ms'),S('analise'))+'</b><span>tempo médio da IA</span></div></div><h2>Por link enviado</h2>'+(Object.keys(j.links).length?tab(['Link','Aparelhos','Aberturas','Análises','Última vez'],Object.entries(j.links).sort((a,b)=>b[1].abrir-a[1].abrir).map(([n,x])=>['?de='+n,x.novo,x.abrir,x.analise,new Date(x.ult).toLocaleString('pt-PT')])):'<p>Ainda nenhum. Envie o link com uma etiqueta no fim, por exemplo /?de=grupo-xitique.</p>')+'<h2>Por dia</h2>'+tab(['Dia','Aparelhos','Aberturas','Análises','Erros da IA','Tempo da IA'],j.days.map(d=>[d.dia,d.novo,d.abrir,d.analise,d.erro,seg(d.ms,d.analise)]))};
</script></body></html>`;
