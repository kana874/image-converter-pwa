import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const standalone = path.join(root, 'dist', `image-converter-standalone-v${pkg.version}.html`);

if (!fs.existsSync(standalone)) throw new Error(`Standalone HTML not found: ${standalone}`);

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const externalRequests = [];
  const pageErrors = [];
  const consoleErrors = [];

  page.on('request', request => {
    if (/^https?:/i.test(request.url())) externalRequests.push(request.url());
  });
  page.on('pageerror', error => {
    pageErrors.push(error.message);
    console.error('PAGEERROR:', error.message);
  });
  page.on('console', message => {
    if (message.type() === 'error' || message.type() === 'warning') {
      const text = `${message.type().toUpperCase()}: ${message.text()}`;
      consoleErrors.push(text);
      console.error('BROWSER:', text);
    }
  });

  await page.goto(pathToFileURL(standalone).href, { waitUntil: 'load' });
  await page.waitForTimeout(1000);

  const initial = await page.evaluate(() => ({
    readyState: document.readyState,
    hasOutputFormat: !!document.getElementById('outputFormat'),
    optionValues: [...document.querySelectorAll('#outputFormat option')].map(option => option.value),
    hasJxlCodec: !!globalThis.__JXL_STANDALONE__,
    hasHeifModule: !!globalThis.libheif,
    status: document.getElementById('status')?.textContent || '',
    engineTitle: document.getElementById('engineTitle')?.textContent || '',
    engineSub: document.getElementById('engineSub')?.textContent || ''
  }));
  console.log('INITIAL:', JSON.stringify(initial));

  if (!initial.hasOutputFormat) throw new Error('Application DOM is missing #outputFormat.');
  if (pageErrors.length) throw new Error(`Page errors before app startup: ${pageErrors.join(' | ')}`);
  if (!initial.optionValues.includes('image/jxl')) {
    throw new Error(`JXL output option was not installed. Diagnostics: ${JSON.stringify(initial)}; console=${consoleErrors.join(' | ')}`);
  }

  const smoke = await page.evaluate(async () => {
    const codec = globalThis.__JXL_STANDALONE__;
    if (!codec || typeof codec.encode !== 'function' || typeof codec.decode !== 'function') {
      throw new Error('Standalone JXL codec is not available.');
    }

    const pixels = new Uint8ClampedArray([
      255, 0, 0, 255,
      0, 255, 0, 255,
      0, 0, 255, 255,
      255, 255, 255, 128
    ]);
    const source = new ImageData(pixels, 2, 2);
    const encoded = await codec.encode(source, { quality: 90, effort: 7, lossless: false });
    const decoded = await codec.decode(encoded);

    return {
      encodedBytes: encoded.byteLength,
      width: decoded.width,
      height: decoded.height,
      outputOptions: [...document.querySelectorAll('#outputFormat option')].map(option => option.value),
      heading: document.querySelector('header h1')?.textContent || '',
      badge: document.getElementById('modeBadge')?.textContent || '',
      engineTitle: document.getElementById('engineTitle')?.textContent || ''
    };
  });

  const fixture = await page.evaluate(async () => {
    const B = globalThis.Mediabunny;
    if (!B || !document.getElementById('videoModePanel')) throw new Error('Video engine/UI missing');
    if (!await B.canEncodeVideo('vp8', {width:64,height:64,bitrate:300000})) throw new Error('Chromium VP8 encoder unavailable');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const target = new B.BufferTarget();
    const output = new B.Output({format:new B.WebMOutputFormat(),target});
    const source = new B.CanvasSource(canvas,{codec:'vp8',bitrate:300000});
    output.addVideoTrack(source);
    await output.start();
    for(let i=0;i<6;i++){
      ctx.fillStyle = i%2?'blue':'red';ctx.fillRect(0,0,64,64);
      await source.add(i/6,1/6);
    }
    await output.finalize();
    return Array.from(new Uint8Array(target.buffer));
  });
  await page.locator('button[data-mode="video"]').click();
  if(await page.locator('#videoDrop').textContent().then(t=>t.includes('iPhone / Galaxy'))) throw new Error('Unwanted video caption');
  const tabRows=await page.locator('#imageToolTabs button').evaluateAll(buttons=>new Set(buttons.map(b=>b.getBoundingClientRect().top)).size);
  if(tabRows!==1) throw new Error('Four tabs must be on one row');
  await page.selectOption('#videoFormat','webm');
  await page.selectOption('#videoStorage','memory');
  await page.selectOption('#videoCodec','vp8');
  await page.fill('#videoBitrate','0.3');
  await page.locator('#videoInput').setInputFiles({name:'fixture.webm',mimeType:'video/webm',buffer:Buffer.from(fixture)});
  await page.locator('#videoRun').click();
  await page.waitForFunction(()=>document.getElementById('videoStatus').textContent.includes('処理終了。'),{},{timeout:60000});
  const result = await page.locator('#videoStatus').textContent();
  if(!result.includes('成功 1 / 失敗 0')) throw new Error('Video conversion failed: '+result+' / '+await page.locator('#videoFiles').textContent());
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#videoFiles button').first().click();
  const downloaded = await downloadPromise;
  if(downloaded.suggestedFilename()!=='fixture_converted.webm') throw new Error('Unexpected video filename');
  console.log('PASS: offline video transcode and download');

  if (externalRequests.length) throw new Error(`External network request detected: ${externalRequests.join(', ')}`);
  if (pageErrors.length) throw new Error(`Page errors: ${pageErrors.join(' | ')}`);
  if (smoke.encodedBytes <= 0 || smoke.width !== 2 || smoke.height !== 2) {
    throw new Error(`JXL round-trip failed: ${JSON.stringify(smoke)}`);
  }
  if (!smoke.outputOptions.includes('image/jxl')) throw new Error('JXL output option was not installed.');
  if (!smoke.badge.includes('単一HTML版')) throw new Error(`Standalone badge missing: ${smoke.badge}`);
  if (!smoke.engineTitle.includes('準備完了')) throw new Error(`HEIC engine did not initialize: ${smoke.engineTitle}`);

  console.log('PASS: file:// standalone page loaded without network access');
  console.log(`PASS: JXL encode/decode smoke test (${smoke.encodedBytes} bytes)`);
} finally {
  await browser.close();
}
