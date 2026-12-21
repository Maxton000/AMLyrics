
window.AMLyricsNativeRaw = {
  notifyReady(){}, log(){}, fetchLyric(){}, seekTo(){}, sendCommand(){},
  setVolume(){}, setLoopMode(){}, setStatusBarStyle(){}, fetchQueue(){},
  share(){}, openCastPicker(){}, toggleFullscreen(){}, close(){}, minimize(){},
  dragStart(){}, dragEnd(){}, setLyricSources(){},
  getLyricSources(){ return JSON.stringify({priority:['ncm','qq_music','kugou','amll_ttml'],all:['ncm','qq_music','kugou','amll_ttml'],labels:{ncm:'网易云音乐'}}); }
};
