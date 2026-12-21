/**
 * 安卓版横屏布局验证（开发期工具，不参与打包）。
 * 用 Electron 加载 AMLyrics-Android/www 的真实前端，注入模拟播放状态与歌词，
 * 在手机横屏尺寸下测量分栏结构、控制区可点击性、溢出与歌词行位置，并截图。
 *
 * 用法：
 *   electron.exe tools/promo/verify_landscape.cjs --w=915 --h=412 --tag=915x412
 *   electron.exe tools/promo/verify_landscape.cjs --w=915 --h=412 --tag=915x412 --orient=portrait
 */
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const ANDROID_WWW = path.join(ROOT, '..', 'AMLyrics-Android', 'www');
const ASSETS = path.join(__dirname, 'assets');
const OUT = path.join(__dirname, 'out');
function arg(n, d) { const h = process.argv.find(a => a.startsWith('--' + n + '=')); return h ? h.slice(n.length + 3) : d; }
const W = Number(arg('w', 915));
const H = Number(arg('h', 412));
const TAG = arg('tag', W + 'x' + H);
const ORIENT = arg('orient', '');
const MODE = arg('mode', 'lyrics');   // lyrics | main
const TITLE = arg('title', '星河渡口');
const ARTIST = arg('artist', '月见');

app.setPath('userData', path.join(__dirname, '.udata-verify'));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('enable-features', 'OverlayScrollbar');

const PRELOAD = path.join(__dirname, '.verify-preload.cjs');
fs.writeFileSync(PRELOAD, `
window.AMLyricsNativeRaw = {
  notifyReady(){}, log(){}, fetchLyric(){}, seekTo(){}, sendCommand(){},
  setVolume(){}, setLoopMode(){}, setStatusBarStyle(){}, fetchQueue(){},
  share(){}, openCastPicker(){}, toggleFullscreen(){}, close(){}, minimize(){},
  dragStart(){}, dragEnd(){}, setLyricSources(){},
  getLyricSources(){ return JSON.stringify({priority:['ncm','qq_music','kugou','amll_ttml'],all:['ncm','qq_music','kugou','amll_ttml'],labels:{ncm:'网易云音乐'}}); }
};
`);

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const win = new BrowserWindow({
    width: W, height: H, useContentSize: true,
    show: false, frame: false, backgroundColor: '#000000',
    webPreferences: {
      preload: PRELOAD,
      offscreen: true,
      backgroundThrottling: false,
      contextIsolation: false,
      nodeIntegration: false,
      webSecurity: false
    }
  });
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  await win.loadFile(path.join(ANDROID_WWW, 'index.html'));

  for (let i = 0; i < 100; i++) {
    const ok = await js("typeof window.AMLyricsApp === 'object' && window.AMLyricsApp !== null");
    if (ok) break;
    await sleep(100);
  }

  const cover = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(ASSETS, 'cover.jpg')).toString('base64');
  const ttml = fs.readFileSync(path.join(ASSETS, 'lyric.ttml'), 'utf8');
  await js(`(() => {
    window.__cover = ${JSON.stringify(cover)};
    window.__ttml = ${JSON.stringify(ttml)};
    window.AMLyricsApp.onPlaybackUpdate({
      title:${JSON.stringify(TITLE)}, artist:${JSON.stringify(ARTIST)}, album:'夜航',
      position:41500, duration:214000, state:'playing',
      isFavorite:false, loopMode:0, coverBase64: window.__cover, syncAt: Date.now()
    });
    window.AMLyricsApp.onLyricResult({ rawText: window.__ttml, format:'TTML', source:'amll_ttml' });
    return true;
  })()`);
  await sleep(600);
  if (MODE !== 'main') {
    await js(`(() => { const b=document.querySelector('button[aria-label="歌词"]'); if(b) b.click(); return !!b; })()`);
  }
  // 等歌词行真正渲染出来（AMLL 挂载与布局有延迟，过早测量会得到 0 行）
  for (let i = 0; i < 40; i++) {
    const n = await js("document.querySelectorAll('.FmKaba_lyricLineWrapper').length");
    if (n > 0) break;
    await sleep(150);
  }
  await sleep(900);

  const m = await js(`(() => {
    const R = (e) => { if(!e) return null; const r=e.getBoundingClientRect();
      return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),
              b:Math.round(r.bottom),r:Math.round(r.right)}; };
    const q = (s) => document.querySelector(s);
    const rect = (s) => R(q(s));
    const vw = innerWidth, vh = innerHeight;

    // 1) 结构区块
    const top = rect('.player-view.lyrics-mode .player-top');
    const fixed = rect('.player-fixed');
    const layer = rect('.lyrics-layer');
    const wrap = rect('.lyric-player-wrap');

    // 2) 左栏溢出：player-top / player-fixed 是否超出视口或被裁
    const topEl = q('.player-view.lyrics-mode .player-top');
    const fixedEl = q('.player-fixed');
    const overflow = {
      topScrollH: topEl ? topEl.scrollHeight : null,
      topClientH: topEl ? topEl.clientHeight : null,
      topClipped: topEl ? topEl.scrollHeight - topEl.clientHeight : null,
      fixedBottom: fixed ? fixed.b : null,
      vh,
      fixedOutside: fixed ? Math.max(0, fixed.b - vh) : null,
      topOutside: top ? Math.max(0, top.b - vh) : null
    };

    // 3) 可点击性：对每个可交互元素中心做 elementFromPoint 命中判定
    const clickTargets = [];
    document.querySelectorAll('.player-fixed button, .player-fixed input, .player-top button').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return;
      const cx = Math.round(r.x + r.width/2), cy = Math.round(r.y + r.height/2);
      const inView = cx >= 0 && cy >= 0 && cx < vw && cy < vh;
      let hitEl = null, ok = false;
      if (inView) {
        hitEl = document.elementFromPoint(cx, cy);
        // 严格命中：命中的必须是元素本身或其子节点；被其他层覆盖（如歌词层）判为不可点
        ok = !!(hitEl && (hitEl === el || el.contains(hitEl)));
      }
      const label = el.getAttribute('aria-label') || (el.className || '').toString().slice(0, 26) || el.tagName;
      const self = R(el);
      clickTargets.push({ label, x:self.x, y:self.y, w:self.w, h:self.h,
        inView, ok, hit: hitEl ? (hitEl.tagName + '.' + String(hitEl.className).slice(0,20)) : null });
    });
    const unclickable = clickTargets.filter(t => !t.ok);

    // 4) 歌词行：取渲染出来的行，找最亮（当前行）
    const lines = [...document.querySelectorAll('.FmKaba_lyricLineWrapper')].map((e) => {
      const r = e.getBoundingClientRect();
      return { y:Math.round(r.y), h:Math.round(r.height), op:Number(getComputedStyle(e).opacity)||0,
               txt:(e.innerText||'').replace(/\\s+/g,' ').slice(0,18) };
    }).filter(l => l.h > 0).sort((a,b) => b.op - a.op || a.y - b.y);
    const active = lines[0] || null;
    const visibleLines = lines.filter(l => l.y > -20 && l.y < vh + 20);

    // 5) 结构关系：歌词层是否压住左栏
    const overlapLeft = (top && layer) ? Math.max(0, Math.min(top.r, layer.r) - Math.max(top.x, layer.x)) : null;

    const clock = q('.amll-clock');
    const clockVisible = !!(clock && getComputedStyle(clock).display !== 'none');
    const row = q('button[aria-label="显示时钟"]');
    const rowEl = row && (row.closest('.more-row') || row.parentElement);

    return { win:{w:vw,h:vh}, orient: matchMedia('(orientation: landscape)').matches,
      layout:{ top, fixed, layer, wrap }, overflow,
      clickTotal: clickTargets.length, unclickable,
      active, visibleLineCount: visibleLines.length, lines: visibleLines.slice(0,5),
      overlapLeft, clockVisible,
      clockToggleHidden: rowEl ? (getComputedStyle(rowEl).display === 'none') : 'no-row' };
  })()`);
  console.log('VERIFY ' + TAG + ' ' + JSON.stringify(m));

  const img = await wc.capturePage();
  fs.writeFileSync(path.join(OUT, 'verify_' + TAG + '.png'), img.toPNG());
  app.quit();
});
