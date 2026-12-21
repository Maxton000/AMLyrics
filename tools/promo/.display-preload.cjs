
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
