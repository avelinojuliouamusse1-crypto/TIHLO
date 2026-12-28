// Contas, prova de vendas e critérios sem dados, com as funções da própria página. node tools/test-contas.mjs
import fs from 'node:fs'; import assert from 'node:assert';
const h = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const pega = (a, b) => { const i = h.indexOf(a), j = h.indexOf(b, i); assert(i > 0 && j > 0, 'não encontrei ' + a); return h.slice(i, j + b.length); };
const src = ["const L=(a)=>a,R0={tst:{meta:3}};let N={};const numGet=()=>N;const mt=n=>Math.round(n)+' MT';",
  pega('const sim=(', 'null}};'), pega('const sensi=', '\n'), pega('const FALTA=', '\n'), pega('const tem=', '\n'), pega('const contas=', '\n'),
  pega('const choque=', '\n'), pega('function valJudge', '\n}\n'), pega('const semNota=', '\n'), pega('const cl=', '\n'), pega('const liso=', '\n'),
  "let TXT='';const $=()=>({value:TXT});let PER={};", pega('const citou=', '\n'), pega('const dinGet=', '\n'),
  'return{sim,sensi,FALTA,contas,choque,valJudge,semD,citou,dinGet,txt:t=>TXT=t,per:p=>PER=p}'].join('\n');
const f = new Function(src)();
const c = { investimento: 60000, fixos: 10000, preco: 500, custo: 300, vendas: 100, dias: 0 };
let s = f.sim(c); assert.equal(s.u, 200); assert.equal(s.lu, 10000); assert.equal(s.be, 50);
// conta feita à mão: rampa 30, 44, 58, 72, 86, 100 % ao longo de 6 meses
let cx = -60000, lo = cx; for (const r of [.3, .44, .58, .72, .86, 1]) { cx += 100 * r * 200 - 10000; lo = Math.min(lo, cx); }
assert(Math.abs(s.pts[6] - cx) < 1e-6 && Math.abs(s.need + lo) < 1e-6);
assert.equal(s.pb, 6 + Math.ceil(-cx / 10000)); // depois do 6.º mês entra 10 000 por mês
const d30 = f.sim({ ...c, dias: 30 }), d45 = f.sim({ ...c, dias: 45 });
assert.equal(d30.lu, s.lu); assert(d30.need > s.need && d45.need > d30.need, 'receber tarde pede mais dinheiro, com o mesmo lucro');
assert.equal(f.sim({ ...c, custo: 600 }).be, null); assert.equal(f.sim({ ...c, custo: 600 }).need, null); // margem negativa
assert.equal(f.sensi(c)[0][0], 'o preço descer 10%'); assert.equal(Math.round(f.sensi(c)[0][1]), 5000);
assert.equal(f.contas({ preco: 500, vendas: 10, custo: 0, fixos: 0 }), false); assert.equal(f.contas({ preco: 500, vendas: 10, custo: 0, fixos: 0, z: { custo: 1, fixos: 1 } }), true);
assert.deepEqual(f.FALTA({ preco: 500 }), ['custo por venda', 'custos fixos', 'vendas por mês']);
const V = (o) => f.valJudge({ cont: 0, int: 0, orc: 0, ven: 0, rec: 0, rep: 0, ...o })?.[4];
assert.equal(V({}), undefined); assert.equal(V({ cont: 30, int: 25 }), 'nao'); assert.equal(V({ cont: 12, int: 9 }), 'pouco'); // interesse não é prova
assert.equal(V({ cont: 12, ven: 3 }), 'curso'); assert.equal(V({ cont: 12, ven: 3, rec: 1500 }), 'sim'); // só com dinheiro recebido
assert.equal(V({ cont: 2, ven: 9, rec: 99 }), 'curso'); assert(f.choque({ cont: 2, ven: 9 })); // números que não batem
assert.equal(V({ cont: 200, ven: 3, rec: 1500 }), 'pouco');
assert.equal(f.semD({ cap: 5, nd: ['cap'] }, 'cap'), true); assert.equal(f.semD({ cap: 5, nd: [] }, 'cap'), false);
f.txt('Contabilista em Maputo, 5000 MT por mês'); assert(f.citou('5000 mt por mes') && !f.citou('10 anos de experiência') && !f.citou(''));
for (const [t, v] of [['tenho só 20 mil meticais', 20000], ['Tenho 150.000 MT', 150000], ['tenho 1,5 milhões', 1500000], ['tenho 1 milhão de meticais', 1000000], ['tenho 20 milhas', null], ['tenho 3 carros', null], ['vender pão', null]]) { f.txt(t); assert.equal(f.dinGet(), v, t); }
f.per({ din: 0 }); assert.equal(f.dinGet(), 0);
console.log('contas: tudo certo');
