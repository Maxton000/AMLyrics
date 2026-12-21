/**
 * 单曲匹配源偏好：为某一首歌单独指定匹配源，持久化到 userData。
 * key 与歌词/封面匹配保持一致：title + \u0001 + artist。
 */
'use strict';

const fs = require('fs');
const path = require('path');

let storeFile = '';
let overrides = new Map();

function keyOf(title, artist) {
  return `${String(title || '')}\u0001${String(artist || '')}`;
}

function init(filePath) {
  storeFile = String(filePath || '');
  overrides = new Map();
  try {
    if (storeFile && fs.existsSync(storeFile)) {
      const data = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        for (const [key, value] of Object.entries(data)) {
          if (typeof value === 'string' && value.length > 0) overrides.set(key, value);
        }
      }
    }
  } catch {
    // 文件损坏或首次运行：用空表
  }
  return overrides.size;
}

function getOverride(title, artist) {
  return overrides.get(keyOf(title, artist)) || '';
}

function setOverride(title, artist, source) {
  const key = keyOf(title, artist);
  const value = String(source || '');
  if (value.length === 0) overrides.delete(key);
  else overrides.set(key, value);
  try {
    if (storeFile) {
      fs.mkdirSync(path.dirname(storeFile), { recursive: true });
      const obj = {};
      for (const [k, v] of overrides) obj[k] = v;
      fs.writeFileSync(storeFile, JSON.stringify(obj, null, 2), 'utf8');
    }
  } catch {
    // 写盘失败不影响本次会话内生效
  }
  return getOverride(title, artist);
}

module.exports = { init, keyOf, getOverride, setOverride };
