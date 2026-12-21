/**
 * 宣传片素材录制器（不参与打包，仅开发期使用）。
 *
 * 用途：加载真实渲染层，注入一条虚拟播放状态（封面 + 逐字 TTML 歌词），
 * 按脚本驱动交互（切歌词页 / 开设置面板 / 调字体时差），并把窗口内容逐帧存成 JPEG。
 *
 * 好处：不录桌面、不出现鼠标、不受其它窗口打扰，帧率与画面尺寸完全可控。
 *
 * 用法：
 *   electron.exe tools/promo/recorder.cjs --clip=lyrics --dur=14000 --w=1280 --h=800
 */
'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const ASSETS = path.join(__dirname, 'assets');

function getArg(name, def) {
  const pref = '--' + name + '=';
  const hit = process.argv.find((a) => a.startsWith(pref));
  return hit === undefined ? def : hit.slice(pref.length);
}

const CLIP = getArg('clip', 'lyrics');
const OUT_ROOT = getArg('out', path.join(__dirname, 'out', CLIP));
const FRAME_DIR = path.join(OUT_ROOT, 'frames');
const W = Number(getArg('w', 1280));
const H = Number(getArg('h', 800));
const DUR = Number(getArg('dur', 14000));
const INTERVAL = Number(getArg('interval', 20));
const CAP_MODE = getArg('cap', 'capturepage');
const POSITION = Number(getArg('pos', 41500));

// 独立 userData，避免录制时污染（也没必要复用）真实应用的用户配置
app.setPath('userData', path.join(__dirname, '.udata'));
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
// 固定 1 倍缩放：窗口逻辑尺寸 = 物理像素，截帧尺寸与窗口一致，画面不糊
app.commandLine.appendSwitch('force-device-scale-factor', '1');

const SOURCES = {
  priority: ['ncm', 'qq_music', 'kugou', 'amll_ttml'],
  all: ['ncm', 'qq_music', 'kugou', 'amll_ttml'],
  labels: { ncm: '网易云音乐', qq_music: 'QQ 音乐', kugou: '酷狗音乐', amll_ttml: 'AMLL 逐字库' }
};

/** 渲染层会同步读取歌词源配置（sendSync），必须立刻回包，否则页面卡死 */
ipcMain.on('native:getLyricSources', (event) => {
  event.returnValue = SOURCES;
});
ipcMain.on('native:notifyReady', () => {});
ipcMain.on('native:fetchLyric', () => {});
ipcMain.on('native:setLyricSources', () => {});
ipcMain.on('native:log', (_e, msg) => console.log('[renderer]', msg));
ipcMain.on('native:seekTo', () => {});
ipcMain.on('native:sendCommand', () => {});
ipcMain.on('native:openCastPicker', () => {});
ipcMain.on('native:setVolume', () => {});
ipcMain.on('native:setLoopMode', () => {});
ipcMain.on('native:setStatusBarStyle', () => {});
ipcMain.on('native:share', () => {});
ipcMain.on('native:toggleFullscreen', () => {});
ipcMain.on('native:minimize', () => {});
ipcMain.on('native:close', () => {});
ipcMain.on('native:dragStart', () => {});
ipcMain.on('native:dragEnd', () => {});
ipcMain.on('native:fetchQueue', () => {});

let win = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createWindow() {
  win = new BrowserWindow({
    width: W,
    height: H,
    useContentSize: true,
    frame: false,
    show: true,
    x: 40,
    y: 40,
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(ROOT, 'electron', 'preload.cjs'),
      nodeIntegration: true,
      contextIsolation: false,
      webSecurity: false,
      backgroundThrottling: false
    }
  });
  return win.loadFile(path.join(ROOT, 'renderer', 'index.html'));
}

/** 等待渲染层挂载出 window.AMLyricsApp */
async function waitForApp(wc, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const ok = await wc.executeJavaScript(
      "typeof window.AMLyricsApp === 'object' && window.AMLyricsApp !== null", true);
    if (ok) return true;
    await sleep(120);
  }
  throw new Error('renderer not ready');
}

function makeHelpers(wc) {
  const js = (code) => wc.executeJavaScript(code, true);

  const rectOf = (sel) => js(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);

  return {
    js,
    sleep,
    rectOf,

    /** 注入封面与歌词文本（只做一次） */
    async bootstrap() {
      const cover = 'data:image/jpeg;base64,' +
        fs.readFileSync(path.join(ASSETS, 'cover.jpg')).toString('base64');
      const ttml = fs.readFileSync(path.join(ASSETS, 'lyric.ttml'), 'utf8');
      await js(`(() => {
        window.__cover = ${JSON.stringify(cover)};
        window.__ttml = ${JSON.stringify(ttml)};
        return true;
      })()`);
    },

    /** 推送一条虚拟播放状态（position 为毫秒） */
    async setPlayback(position, state = 'playing', duration = 214000) {
      await js(`window.AMLyricsApp.onPlaybackUpdate({
        title: '星河渡口',
        artist: '月见',
        album: '夜航',
        position: ${Math.round(position)},
        duration: ${duration},
        state: ${JSON.stringify(state)},
        isFavorite: false,
        loopMode: 0,
        coverBase64: window.__cover,
        syncAt: Date.now()
      })`);
    },

    /** 推送逐字歌词 */
    async pushLyric() {
      await js(`window.AMLyricsApp.onLyricResult({
        rawText: window.__ttml, format: 'TTML', source: 'amll_ttml'
      })`);
    },

    async click(sel) {
      const result = await js(`(() => {
        const el = document.querySelector(${JSON.stringify(sel)});
        if (el === null) return 'MISS ${sel.replace(/'/g, '')}';
        el.click();
        return 'OK';
      })()`);
      if (result !== 'OK') console.log('[recorder] click failed:', result);
      return result;
    },

    /** 移动鼠标到元素中心，触发 :hover 高亮 */
    async hover(sel) {
      const r = await rectOf(sel);
      if (r === null) return false;
      wc.sendInputEvent({ type: 'mouseMove', x: Math.round(r.x), y: Math.round(r.y) });
      return true;
    },

    /** 按下+抬起的完整点击（部分控件依赖 pointerdown） */
    async pointerClick(sel) {
      const r = await rectOf(sel);
      if (r === null) return false;
      const x = Math.round(r.x);
      const y = Math.round(r.y);
      wc.sendInputEvent({ type: 'mouseMove', x, y });
      await sleep(60);
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      await sleep(80);
      wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      return true;
    }
  };
}

/** 逐帧截屏：固定节流间隔，记录每帧真实时间戳，后期按时间重采样成恒定帧率 */
function startCapture(wc) {
  fs.rmSync(FRAME_DIR, { recursive: true, force: true });
  fs.mkdirSync(FRAME_DIR, { recursive: true });
  const stamps = [];
  const t0 = Date.now();
  let running = true;

  if (CAP_MODE === 'frames') {
    // 画面每次重绘都推一帧，理论 60fps，运动最顺滑
    wc.beginFrameSubscription(false, (image) => {
      if (!running) return;
      const t = Date.now() - t0;
      const index = stamps.length + 1;
      const name = 'f' + String(index).padStart(5, '0') + '.jpg';
      try {
        fs.writeFileSync(path.join(FRAME_DIR, name), image.toJPEG(94));
        stamps.push({ i: index, t, w: image.getSize().width, h: image.getSize().height });
      } catch (error) {
        console.log('[recorder] frame write failed:', error.message);
      }
    });
    return {
      stop() {
        running = false;
        wc.endFrameSubscription();
        return stamps;
      }
    };
  }

  let busy = false;
  const timer = setInterval(() => {
    if (!running || busy) return;
    busy = true;
    const t = Date.now() - t0;
    wc.capturePage().then((img) => {
      if (!running) return;
      const index = stamps.length + 1;
      const name = 'f' + String(index).padStart(5, '0') + '.jpg';
      try {
        fs.writeFileSync(path.join(FRAME_DIR, name), img.toJPEG(94));
        stamps.push({ i: index, t, w: img.getSize().width, h: img.getSize().height });
      } catch (error) {
        console.log('[recorder] frame write failed:', error.message);
      }
    }).catch(() => {}).finally(() => {
      busy = false;
    });
  }, INTERVAL);

  return {
    stop() {
      running = false;
      clearInterval(timer);
      return stamps;
    }
  };
}

/** 各镜头的驱动脚本：返回时录制结束 */
const CLIPS = {
  /** 播放页停留 → 点「歌词」进入歌词页（含 FLIP 形变）→ 逐字滚动 */
  async lyrics(ctx) {
    await ctx.setPlayback(POSITION);
    await ctx.sleep(300);
    await ctx.pushLyric();
    await ctx.sleep(2600);
    await ctx.click('[aria-label="歌词"]');
    await ctx.sleep(18000);
  },

  /** 播放页：封面 + 时钟 + 进度 + 控制栏 */
  async player(ctx) {
    await ctx.setPlayback(POSITION, 'playing');
    await ctx.sleep(300);
    await ctx.pushLyric();
    await ctx.sleep(9500);
  },

  /** 设置面板：开面板 → 切字体档位 → 调时差 → 调歌词源顺序 */
  async settings(ctx) {
    await ctx.setPlayback(POSITION, 'paused');
    await ctx.sleep(200);
    await ctx.pushLyric();
    await ctx.sleep(1200);
    await ctx.pointerClick('[aria-label="更多"]');
    await ctx.sleep(1400);
    await ctx.hover('[aria-label="增大字体"]');
    await ctx.sleep(700);
    await ctx.click('[aria-label="增大字体"]');
    await ctx.sleep(900);
    await ctx.hover('[aria-label="歌词提前"]');
    await ctx.sleep(600);
    await ctx.click('[aria-label="歌词提前"]');
    await ctx.sleep(900);
    await ctx.hover('.source-row:nth-child(3) [aria-label="上移"]');
    await ctx.sleep(500);
    await ctx.click('.source-row:nth-child(3) [aria-label="上移"]');
    await ctx.sleep(1600);
    await ctx.hover('.more-header');
    await ctx.sleep(3200);
  },

  /** 桌面小挂件形态：小窗歌词页，展示「可缩放成小挂件」 */
  async mini(ctx) {
    await ctx.setPlayback(POSITION);
    await ctx.sleep(300);
    await ctx.pushLyric();
    await ctx.sleep(1800);
    await ctx.click('[aria-label="歌词"]');
    await ctx.sleep(13000);
  },

  /** 量尺：打印关键元素位置，用于挑选不裁切的窗口尺寸 */
  async measure(ctx) {
    await ctx.setPlayback(POSITION, 'paused');
    await ctx.sleep(200);
    await ctx.pushLyric();
    await ctx.sleep(1500);
    const rects = await ctx.js(`(() => {
      const pick = (sel) => {
        const el = document.querySelector(sel);
        if (el === null) return null;
        const r = el.getBoundingClientRect();
        return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), w: Math.round(r.width) };
      };
      return {
        inner: [window.innerWidth, window.innerHeight],
        clock: pick('.amll-clock'),
        cover: pick('.flip-cover'),
        track: pick('.player-track-row'),
        progress: pick('.player-progress'),
        controls: pick('.player-controls'),
        fixed: pick('.player-fixed'),
        top: pick('.player-top')
      };
    })()`);
    console.log('MEASURE ' + JSON.stringify(rects));
    await ctx.click('[aria-label="歌词"]');
    await ctx.sleep(1200);
    const lyricRects = await ctx.js(`(() => {
      const pick = (sel) => {
        const el = document.querySelector(sel);
        if (el === null) return null;
        const r = el.getBoundingClientRect();
        return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) };
      };
      return { layer: pick('.lyrics-layer'), wrap: pick('.lyric-player-wrap'), clock: pick('.amll-clock'), lines: document.querySelectorAll('.amll-lyric-player p').length };
    })()`);
    console.log('MEASURE_LYRIC ' + JSON.stringify(lyricRects));
  }
};

app.whenReady().then(async () => {
  try {
    await createWindow();
    const wc = win.webContents;
    await waitForApp(wc);
    const ctx = makeHelpers(wc);
    await ctx.bootstrap();

    const plan = CLIPS[CLIP];
    if (!plan) throw new Error('unknown clip: ' + CLIP);

    const recorder = startCapture(wc);
    await plan(ctx);
    const stamps = recorder.stop();

    fs.writeFileSync(path.join(OUT_ROOT, 'meta.json'), JSON.stringify({
      clip: CLIP, width: W, height: H, interval: INTERVAL,
      plannedMs: DUR, frames: stamps
    }, null, 2));

    const span = stamps.length > 0 ? stamps[stamps.length - 1].t : 0;
    console.log(`[recorder] clip=${CLIP} frames=${stamps.length} span=${span}ms fps=${(stamps.length / (span / 1000)).toFixed(1)}`);
  } catch (error) {
    console.error('[recorder] failed:', error.stack || error.message);
    process.exitCode = 1;
  }
  app.quit();
});
