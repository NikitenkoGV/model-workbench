// Refresh embedded scripts so index.html also runs as a standalone download.
const fs = require('node:fs');
const path = require('node:path');
const index = path.join(__dirname, 'index.html');
let html = fs.readFileSync(index, 'utf8');
for (const name of ['model', 'editor']) {
  const block = new RegExp('<script data-source="' + name + '[.]js">[\\s\\S]*?</script>');
  if (!block.test(html)) throw new Error('Missing script block: ' + name);
  const source = fs.readFileSync(path.join(__dirname, name + '.js'), 'utf8');
  html = html.replace(block, () => '<script data-source="' + name + '.js">\n' + source + '</script>');
}
fs.writeFileSync(index, html);
