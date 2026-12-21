/**
 * 宣传片逐帧渲染器：加载 promo.html，按 1/30 秒步进调用 window.seek(t)，
 * 把窗口画面以原始像素直接管道给 ffmpeg 编码（不落盘中间帧，省几十 GB）。
 *
 * 用法：
 *   electron.exe tools/promo/render.cjs --out=out/promo.mp4 [--from=0] [--to=71]
 */
'use strict';

const { app, BrowserWindow } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

function getArg(name, def) {
  const pref = '--' + name + '=';
  const hit = process.argv.find((a) => a.startsWith(pref));
  return hit === undefined ? def : hit.slice(pref.length);
}

const FPS = 30;
const W = 1920;
const H = 1080;
const FROM = Number(getArg('from', 0));
const TOTAL = Number(getArg('to', 71));
const OUT = getArg('out', path.join(__dirname, 'out', 'promo.mp4'));

app.setPath('userData', path.join(__dirname, '.udata-render'));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: W,
    height: H,
    useContentSize: true,
    // 离屏渲染：不需要窗口上屏也能持续合成新帧，
    // 否则隐藏/移出屏幕的窗口会被节流，capturePage 会拿到过期帧（黑帧）
    show: false,
    frame: false,
    backgroundColor: '#05080b',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      offscreen: true,
      backgroundThrottling: false,
      webSecurity: false
    }
  });

  win.webContents.setFrameRate(FPS);

  const ff = spawn('ffmpeg', [
    '-y', '-v', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${W}x${H}`, '-framerate', String(FPS),
    '-i', 'pipe:0',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '17',
    '-pix_fmt', 'yuv420p', '-g', '60',
    '-movflags', '+faststart',
    OUT
  ], { stdio: ['pipe', 'inherit', 'inherit'] });

  const write = (buf) => new Promise((resolve) => {
    if (ff.stdin.write(buf)) resolve();
    else ff.stdin.once('drain', resolve);
  });

  try {
    await win.loadFile(path.join(__dirname, 'promo.html'));
    const wc = win.webContents;
    await wc.executeJavaScript('window.ready', true);

    const totalFrames = Math.round((TOTAL - FROM) * FPS);
    const started = Date.now();
    for (let i = 0; i < totalFrames; i++) {
      const t = FROM + i / FPS;
      await wc.executeJavaScript(`window.seek(${t.toFixed(4)})`, true);
      // 离屏模式下 capturePage 会强制合成当前状态，实测每帧 80-90ms，稳定可用
      const img = await wc.capturePage();
      const size = img.getSize();
      if (i === 0) console.log(`[render] frame size ${size.width}x${size.height}`);
      await write(img.toBitmap());
      if (i % 60 === 0) {
        const per = (Date.now() - started) / (i + 1);
        console.log(`[render] ${i}/${totalFrames} t=${t.toFixed(2)}s ${per.toFixed(0)}ms/frame`);
      }
    }

    ff.stdin.end();
    await new Promise((resolve) => ff.on('close', resolve));
    console.log(`[render] done ${totalFrames} frames -> ${OUT} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    console.log('[render] size ' + (fs.statSync(OUT).size / 1048576).toFixed(1) + ' MB');
  } catch (error) {
    console.error('[render] failed:', error.stack || error.message);
    try { ff.kill(); } catch (e) { /* ignore */ }
    process.exitCode = 1;
  }
  app.quit();
});
