/**
 * 安卓桥接契约验证：加载 AMLyrics-Android/www/index.html，mock 原生对象，
 * 验证 shim 把 setKeepScreenOn / setImmersive / setStatusBarStyle 正确转成原生契约字符串。
 * 用法：env -u ELECTRON_RUN_AS_NODE electron.exe tools/promo/verify_display_bridge.cjs
 */
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const WWW = path.join(__dirname, '..', '..', '..', 'AMLyrics-Android', 'www');
app.setPath('userData', path.join(__dirname, '.udata-verify-display'));

const PRELOAD = path.join(__dirname, '.display-preload.cjs');
fs.writeFileSync(PRELOAD, `
window.__calls = [];
function rec(name) {
  return function () {
    window.__calls.push({ name: name, args: Array.prototype.slice.call(arguments) });
  };
}
window.AMLyricsNativeRaw = {
  notifyReady: rec('notifyReady'), log: rec('log'), fetchLyric: rec('fetchLyric'),
  seekTo: rec('seekTo'), sendCommand: rec('sendCommand'), setVolume: rec('setVolume'),
  setLoopMode: rec('setLoopMode'), setStatusBarStyle: rec('setStatusBarStyle'),
  fetchQueue: rec('fetchQueue'), share: rec('share'), openCastPicker: rec('openCastPicker'),
  toggleFullscreen: rec('toggleFullscreen'), close: rec('close'), minimize: rec('minimize'),
  dragStart: rec('dragStart'), dragEnd: rec('dragEnd'),
  setKeepScreenOn: rec('setKeepScreenOn'), setImmersive: rec('setImmersive'),
  setLyricSources: rec('setLyricSources'),
  getLyricSources: function () { return '{"priority":[],"all":[],"labels":{}}'; }
};
`);

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({
      width: 900, height: 420, show: false, frame: false,
      webPreferences: {
        preload: PRELOAD, offscreen: true, contextIsolation: false,
        nodeIntegration: false, webSecurity: false
      }
    });
    const js = (c) => win.webContents.executeJavaScript(c, true);
    await win.loadFile(path.join(WWW, 'index.html'));
    await sleep(400);

    const result = await js(`(() => {
      const n = window.AMLyricsNative;
      const methods = ['setKeepScreenOn', 'setImmersive', 'setStatusBarStyle', 'toggleFullscreen'];
      const present = methods.filter(m => n && typeof n[m] === 'function');
      window.__calls.length = 0;
      n.setKeepScreenOn(true);
      n.setKeepScreenOn(false);
      n.setImmersive(true);
      n.setImmersive(false);
      n.setStatusBarStyle(true);
      n.setStatusBarStyle(false);
      return { present: present, calls: window.__calls };
    })()`);

    const expect = [
      ['setKeepScreenOn', ['1']], ['setKeepScreenOn', ['0']],
      ['setImmersive', ['1']], ['setImmersive', ['0']],
      ['setStatusBarStyle', ['true']], ['setStatusBarStyle', ['false']]
    ];
    const got = result.calls.map(function (c) { return [c.name, c.args]; });
    const ok = JSON.stringify(got) === JSON.stringify(expect) && result.present.length === 4;
    console.log('DISPLAY_BRIDGE ' + (ok ? 'PASS' : 'FAIL') + ' ' + JSON.stringify(result));
  } catch (e) {
    console.log('DISPLAY_BRIDGE ERROR ' + (e && e.message ? e.message : String(e)));
  } finally {
    setTimeout(function () { app.quit(); }, 300);
  }
});
