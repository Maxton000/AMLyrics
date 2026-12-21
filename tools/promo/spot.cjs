'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
app.setPath('userData', path.join(__dirname, '.udata-spot'));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.disableHardwareAcceleration();
const times = (process.argv.find(a => a.startsWith('--times=')) || '--times=14,20,37,47').slice(8).split(',').map(Number);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1920, height: 1080, useContentSize: true, show: false, frame: false, webPreferences: { offscreen: true, backgroundThrottling: false, webSecurity: false } });
  await win.loadFile(path.join(__dirname, 'promo.html'));
  const wc = win.webContents;
  await wc.executeJavaScript('window.ready', true);
  for (const t of times) {
    await wc.executeJavaScript(`window.seek(${t})`, true);
    const img = await wc.capturePage();
    fs.writeFileSync(path.join(__dirname, 'out', 'spot_' + t + '.png'), img.resize({ width: 1100 }).toPNG());
  }
  console.log('SPOT_DONE');
  app.quit();
});
