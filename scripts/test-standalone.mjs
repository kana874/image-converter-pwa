import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const standalone = path.join(root, 'dist', `image-converter-standalone-v${pkg.version}.html`);

if (!fs.existsSync(standalone)) throw new Error(`Standalone HTML not found: ${standalone}`);

const browser = await chromium.launch({ headless: true, args: ['--disable-accelerated-video-encode'] });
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
    hasVideoEngine: typeof globalThis.Mediabunny?.Conversion?.init === 'function',
    hasVideoPanel: !!document.getElementById('videoModePanel'),
    hasVideoTab: !!document.querySelector('button[data-mode="video"]'),
    status: document.getElementById('status')?.textContent || '',
    engineTitle: document.getElementById('engineTitle')?.textContent || '',
    engineSub: document.getElementById('engineSub')?.textContent || ''
  }));
  console.log('INITIAL:', JSON.stringify(initial));

  if (!initial.hasVideoEngine) throw new Error('Standalone Mediabunny export missing: '+JSON.stringify(initial));
  if (!initial.hasVideoPanel || !initial.hasVideoTab) throw new Error('Standalone video UI missing: '+JSON.stringify(initial));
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
    if (!B || typeof B.Conversion?.init !== 'function') throw new Error('Mediabunny conversion API missing');
    if (!document.getElementById('videoModePanel')) throw new Error('Video mode panel missing');
    const probe={width:64,height:64,bitrate:300000};
    const modes={};
    for(const hardwareAcceleration of ['prefer-hardware','no-preference','prefer-software']){
      modes[hardwareAcceleration]=await B.canEncodeVideo('vp8',{...probe,hardwareAcceleration});
    }
    console.info('VP8 encoder probe:',JSON.stringify(modes));
    if(!modes['no-preference']&&!modes['prefer-software'])throw new Error('Chromium VP8 software encoder unavailable: '+JSON.stringify(modes));
    const fixtureMode=modes['no-preference']?'no-preference':'prefer-software';
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const target = new B.BufferTarget();
    const output = new B.Output({format:new B.WebMOutputFormat(),target});
    const source = new B.CanvasSource(canvas,{codec:'vp8',bitrate:300000,hardwareAcceleration:fixtureMode});
    output.addVideoTrack(source);
    await output.start();
    for(let i=0;i<6;i++){
      ctx.fillStyle = i%2?'blue':'red';ctx.fillRect(0,0,64,64);
      await source.add(i/6,1/6);
    }
    await output.finalize();
    return Array.from(new Uint8Array(target.buffer));
  });
  // Explicitly reproduce an environment that rejects hardware encoding.
  // Real software encoding still runs; only the capability probe is wrapped.
  await page.evaluate(()=>{
    const B=globalThis.Mediabunny;
    const original=VideoEncoder.isConfigSupported.bind(VideoEncoder);
    VideoEncoder.isConfigSupported=async config=>config.hardwareAcceleration==='prefer-hardware'
      ? {supported:false,config} : original(config);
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
  const savedStatus=await page.locator('#videoFiles').textContent();
  if(!/自動エンコーダー|ソフトウェア優先/.test(savedStatus))throw new Error('Expected non-hardware encoder mode: '+savedStatus);
  console.log('PASS: offline video transcode, non-hardware encoder fallback and download');

  // OPFS is tested on a secure localhost origin even when file:// disallows it.
  const diskPage=await browser.newPage();
  const diskErrors=[];
  diskPage.on('pageerror',e=>diskErrors.push(e.message));
  await diskPage.route('http://localhost:9876/**',route=>route.fulfill({contentType:'text/html',body:fs.readFileSync(standalone,'utf8')}));
  await diskPage.route('https://**/*',route=>route.abort());
  await diskPage.goto('http://localhost:9876/');
  await diskPage.locator('button[data-mode="video"]').click();
  await diskPage.selectOption('#videoFormat','webm');
  await diskPage.selectOption('#videoCodec','vp8');
  await diskPage.selectOption('#videoStorage','disk');
  await diskPage.fill('#videoBitrate','0.3');
  await diskPage.locator('#videoInput').setInputFiles({name:'disk-fixture.webm',mimeType:'video/webm',buffer:Buffer.from(fixture)});
  await diskPage.locator('#videoRun').click();
  await diskPage.waitForFunction(()=>document.getElementById('videoStatus').textContent.includes('処理終了。'),{},{timeout:60000});
  const diskResult=await diskPage.locator('#videoStatus').textContent();
  if(!diskResult.includes('成功 1 / 失敗 0')) throw new Error('Disk video conversion failed: '+await diskPage.locator('#videoFiles').textContent());
  const diskCheck=await diskPage.evaluate(async()=>{
    const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('video-converter-tmp');
    const entries=[];
    for await(const handle of dir.values()){
      const file=await handle.getFile();
      const input=new Mediabunny.Input({source:new Mediabunny.BlobSource(file),formats:[Mediabunny.WEBM]});
      try{entries.push({size:file.size,duration:await input.computeDuration(),video:!!await input.getPrimaryVideoTrack()})}finally{input.dispose()}
    }
    return entries;
  });
  if(diskCheck.length!==1||!diskCheck[0].video||diskCheck[0].size<=0||Math.abs(diskCheck[0].duration-1)>0.2)throw new Error('Disk video invalid: '+JSON.stringify(diskCheck));
  await diskPage.locator('#videoClear').click();
  await diskPage.waitForFunction(async()=>{const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('video-converter-tmp');return (await dir.keys().next()).done});
  if(diskErrors.length)throw new Error(diskErrors.join(' | '));
  await diskPage.close();
  console.log('PASS: OPFS streaming output, valid duration, and temporary-file cleanup');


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
