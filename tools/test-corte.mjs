// A página aproveita respostas cortadas ou mal formadas. node tools/test-corte.mjs
import fs from 'node:fs'; import assert from 'node:assert';
const h = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
new Function(h.split('<script>\n{')[1].split('}\n</script>')[0]); // sintaxe
const f = new Function(h.match(/function partJSON[\s\S]*?return null\}\n/)[0] + 'return partJSON')();
assert.deepEqual(f('{"a":1,"b":{"c":"x, y"},"d":[1,'), { a: 1, b: { c: 'x, y' } }); // cortada
assert.deepEqual(f('{"a":1,"b":[{"x":1} {"x":2}],"c":3,"d":4}\n#STOP'), { a: 1 }); // mal formada a meio
assert.deepEqual(f('{"palavra":"x","ia":{"v":1}],"capital":{"itens":[{"item":"a}","mt":5}]},"teste":{"dias":'), { palavra: 'x', ia: { v: 1 }, capital: { itens: [{ item: 'a}', mt: 5 }] } }); // parênteses a mais a meio
assert.equal(f('{"a'), null); assert.equal(f(''), null);
console.log('cortes: tudo certo');
