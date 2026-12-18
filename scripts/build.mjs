// Build the fully self-contained index.html — icons, CSS and JS are all inlined.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const readBuf = (p) => fs.readFileSync(path.join(root, p));

const data = JSON.parse(read('src/relics.json'));
const icons = {};
for (const relic of data.relics) {
  const buf = readBuf(path.join('assets', 'relics', relic.iconFile));
  icons[relic.iconFile] = 'data:image/webp;base64,' + buf.toString('base64');
}

let html = read('src/index.template.html');
const parts = {
  '/*__STYLE__*/': read('src/style.css'),
  '/*__DATA__*/': JSON.stringify(data),
  '/*__ICONS__*/': JSON.stringify(icons),
  '/*__AUDIO__*/': read('src/audio.js'),
  '/*__AMBIENT__*/': read('src/ambient.js'),
  '/*__EFFECTS__*/': read('src/effects.js'),
  '/*__APP__*/': read('src/app.js')
};
for (const [token, value] of Object.entries(parts)) {
  if (!html.includes(token)) throw new Error('Template token missing: ' + token);
  html = html.replace(token, () => value);
}
for (const name of ['audio.js', 'ambient.js', 'effects.js', 'app.js']) {
  if (read('src/' + name).includes('</script')) throw new Error(name + ' contains a closing script tag');
}
if (html.includes('/*__')) throw new Error('Unreplaced template token remains');
fs.writeFileSync(path.join(root, 'index.html'), html, 'utf8');
const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log('Built index.html — ' + data.relics.length + ' relics, ' + Object.keys(icons).length + ' icons, ' + kb + ' KB');
