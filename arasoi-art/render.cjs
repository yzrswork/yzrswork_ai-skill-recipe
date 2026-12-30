// カードの面を撮る → 3Dの場面を描く → arasoi/img/ に書き出す
const { chromium } = require('playwright');
const fs = require('fs'), http = require('http'), path = require('path');

const ROOT = path.join(__dirname, '..'), IMG = path.join(ROOT, 'arasoi/img'), OUT = path.join(__dirname, 'out');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  fs.readFile(file.endsWith('/') ? `${file}index.html` : file, (error, data) => {
    res.writeHead(error ? 404 : 200, { 'content-type': TYPES[path.extname(file) || '.html'] ?? 'application/octet-stream' });
    res.end(data);
  });
});

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

  const cards = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 5 });
  await cards.goto(`${base}/arasoi/`);
  await cards.evaluate(async () => {
    const { face, back } = await import('/arasoi/art.js'), { CARDS } = await import('/arasoi/engine.js');
    const font = '/arasoi-art/node_modules/@fontsource/m-plus-rounded-1c/';
    const faces = ['atk3', 'atk4', 'def1', 'def2', 'g100', 'g50', 'g10'].map(t => `<div id="${t}" class="card ${CARDS[t].kind}">${face(t)}</div>`);
    const backs = ['attack', 'defense', 'gold'].map(k => `<div id="back-${k}" class="card back ${k}">${back(k)}</div>`);
    document.body.innerHTML = `<link rel="stylesheet" href="${font}700.css"><link rel="stylesheet" href="${font}900.css">
      <div id="x" style="--cw:100px;display:flex;flex-wrap:wrap;gap:20px;padding:20px">${[...faces, ...backs].join('')}</div>`;
    document.body.style.cssText = 'font-family:"M PLUS Rounded 1c";background:#22302f';
    await new Promise(r => setTimeout(r, 800));
    await document.fonts.ready;
  });
  for (const el of await cards.$$('#x .card')) await el.screenshot({ path: `${OUT}/card-${await el.getAttribute('id')}.png` });

  await Promise.all(['turn', 'fight', 'ogp'].map(async name => {
    const [width, height] = name === 'ogp' ? [1200, 630] : [1000, 560];
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
    await page.goto(`${base}/arasoi-art/scene.html?s=${name}&w=${width}&h=${height}`);
    await page.waitForFunction(() => document.title === 'done', null, { timeout: 90_000 });
    if (name === 'ogp') return page.screenshot({ path: `${OUT}/ogp.png` });
    const data = await page.evaluate(([w, h]) => {
      const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(document.querySelector('canvas'), 0, 0, w, h);
      return c.toDataURL('image/webp', .82);
    }, [width, height]);
    fs.writeFileSync(`${IMG}/${name}.webp`, Buffer.from(data.split(',')[1], 'base64'));
  }));

  const ogp = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await ogp.goto(`${base}/arasoi-art/ogp.html`);
  await ogp.evaluate(() => document.fonts.ready);
  await ogp.waitForTimeout(400);
  await ogp.screenshot({ path: `${IMG}/ogp.jpg`, quality: 86 });
  await browser.close();
  server.close();
})();
