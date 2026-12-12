const appFile = 'itflow_h_th_ng_qu_n_l_d_n_cntt.html';
const assets = new Map([
  ['/', appFile],
  ['/' + appFile, appFile],
]);

for (const file of ['app.css', 'app.js', 'client.js', 'chat.js', 'submission.js', 'favicon.png']) {
  assets.set('/' + file, 'public/' + file);
}
for (const subset of ['latin', 'vietnamese']) {
  for (const weight of [400, 500, 600, 700]) {
    const file = `inter-${subset}-${weight}-normal.woff2`;
    assets.set('/fonts/' + file, 'node_modules/@fontsource/inter/files/' + file);
  }
}
for (const [style, font] of [['regular', 'Phosphor'], ['bold', 'Phosphor-Bold'], ['fill', 'Phosphor-Fill']]) {
  for (const file of ['style.css', font + '.woff2']) {
    assets.set(`/icons/${style}/${file}`, `node_modules/@phosphor-icons/web/src/${style}/${file}`);
  }
}

module.exports = { assets };
