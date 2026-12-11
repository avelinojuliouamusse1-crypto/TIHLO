// Lista os textos em português do index.html para o dicionário EN (tools/extract-strings.mjs)
import fs from 'fs';
const h=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const body=h.slice(h.indexOf('<body>'),h.indexOf('<script>\n{'));
const js=h.slice(h.indexOf('<script>\n{'));
const out=new Set();const add=s=>{s=s.replace(/\s+/g,' ').trim();if(/[a-zà-ú]{2}/i.test(s)&&!/^[\w-]+$/.test(s)||/[à-úç]/i.test(s))out.add(s)};
for(const m of body.matchAll(/>([^<>]+)</g))add(m[1].replace(/&nbsp;/g,' ').replace(/&amp;/g,'&'));
for(const m of body.matchAll(/(?:placeholder|aria-label|title)="([^"]+)"/g))add(m[1]);
const lit=/'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`((?:\\.|[^`\\])*)`/g;
for(const m of js.matchAll(lit)){let s=m[1]??m[2]??m[3];if(!s||s.length<3)continue;if(/^[#.$\[]|^(?:\w+-)*\w+$|^https?:|=>|function|<\/?[a-z]/i.test(s)&&!/[à-úç]/i.test(s.replace(/<[^>]+>/g,'')))continue;
 // separa partes de templates com HTML
 for(const part of s.split(/<[^>]*>|\$\{[^}]*\}/))add(part)}
const arr=[...out].filter(s=>/[a-zà-ú]/i.test(s)&&s.length>1&&!/^[\d\s%.,:;·()+\-–—/]+$/.test(s)&&!/[{}=;]|\bconst\b|\breturn\b/.test(s));
fs.writeFileSync(new URL('./pt-strings.json',import.meta.url),JSON.stringify(arr,null,0).replace(/","/g,'",\n"'));
console.log(arr.length);
