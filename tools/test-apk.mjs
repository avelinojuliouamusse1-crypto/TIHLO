// A cópia do site dentro do APK, com a mesma classe Java, contra um servidor local. node tools/test-apk.mjs
import { execFileSync } from 'node:child_process'; import { createServer } from 'node:http'; import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import assert from 'node:assert'; import { spawn } from 'node:child_process';
const d = mkdtempSync(join(tmpdir(), 'tihlo-')), bin = join(process.env.JAVA_HOME, 'bin'), dados = join(d, 'dados'); mkdirSync(dados);
mkdirSync(join(d, 'mz/tihlo'), { recursive: true }); writeFileSync(join(d, 'mz/tihlo/T.java'), `package mz.tihlo; import java.io.File;
class T { public static void main(String[] a) throws Exception { Copia c = new Copia(new File(a[0]), Integer.parseInt(a[1])); c.arrancar(); if (!c.horaDeVer(System.currentTimeMillis() + 7 * 3600_000L, 6 * 3600_000L) || c.visto.exists() && c.horaDeVer(System.currentTimeMillis(), 6 * 3600_000L)) System.out.print("HORAS "); File f = c.ficheiro("index.html"); System.out.print(f == null ? "apk" : new String(java.nio.file.Files.readAllBytes(f.toPath()), "UTF-8").replaceAll("\\\\D", ""));
 try { System.out.print(" " + c.actualizar(a[2])); c.guardarBiblioteca(a[2] + "/lib.js"); } catch (java.io.IOException e) { System.out.print(" semrede"); } } }`);
execFileSync(join(bin, 'javac.exe'), ['-encoding', 'UTF-8', '-d', d, join(import.meta.dirname, '../android/java/mz/tihlo/Copia.java'), join(d, 'mz/tihlo/T.java')]);
let semMarca = false, v = 1, corte = false, pedidos = [];
const s = createServer((q, r) => { const i = q.url === '/', e = `"${i ? 'p' : 'i'}${v}"`; if (q.url === '/lib.js') return r.end('/* jsPDF */'); if (q.headers['if-none-match'] === e) { pedidos.push(304); return r.writeHead(304).end(); } pedidos.push(200); if (!semMarca) r.setHeader('ETag', e); r.end(i ? `<html>TihloApp ${v}${corte ? '' : '</html>'}` : 'window.TIHLO_EN={}'); });
await new Promise(k => s.listen(0, '127.0.0.1', k)); const url = `http://127.0.0.1:${s.address().port}`;
const T = (versao = 10000, u = url) => new Promise((ok, no) => { let o = ''; const j = spawn(join(bin, 'java.exe'), ['-cp', d, 'mz.tihlo.T', dados, String(versao), u]); j.stdout.on('data', x => o += x); j.stderr.on('data', x => o += x); j.on('exit', () => ok(o)); j.on('error', no); });
assert.equal(await T(), 'apk true');            // 1.ª vez: abre a do APK e deixa a nova à espera
assert.equal(await T(), '1 false'); assert.deepEqual(pedidos, [200, 200, 304, 304]); // nada mudou: não gasta dados
v = 2; corte = true; assert.equal(await T(), '1 false'); assert.equal(await T(), '1 false'); // página cortada é recusada
corte = false; semMarca = true; assert.equal(await T(), '1 true'); assert.equal(await T(10000, 'http://127.0.0.1:9'), '2 semrede'); // site novo; e sem rede abre na mesma
assert.equal(await T(), '2 false'); // sem etiqueta de versão e igual: não troca
assert.equal(await T(10100, 'http://127.0.0.1:9'), 'apk semrede'); // APK mais novo manda
assert.equal(readFileSync(join(dados, 'jspdf.js'), 'utf8'), '/* jsPDF */'); assert(!existsSync(join(dados, 'web')));
s.close(); rmSync(d, { recursive: true, force: true }); console.log('cópia no telemóvel: tudo certo');
