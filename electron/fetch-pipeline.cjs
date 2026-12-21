/**
 * 统一「封面 + 歌词」获取流水线。
 *
 * 行为（按用户要求）：
 *  1. 先按源顺序尝试；单曲若指定了匹配源，则该源排在最前（失败后仍按顺序回退其余源）。
 *  2. 每个源最多尝试 3 次（MAX_ATTEMPTS_PER_SOURCE）；同一轮并行取封面与歌词。
 *  3. 封面或歌词任意一项失败，就重新从同一个源获取（不保留半套结果）。
 *  4. 同一源 3 次仍未同时拿到两项，则自动切换到顺序中的下一个源。
 *  5. 酷狗 / AMLL 逐字库没有封面接口，视为「封面不适用」，只要求歌词命中。
 *  6. 全过程不读缓存：每次调用都是真实网络尝试，保证「重新获取」确实生效。
 *  7. shouldAbort() 为真时丢弃迟到结果（切歌/新请求代次），避免旧歌覆盖新歌。
 *
 * 兜底：若所有源都未能在同一轮同时成功，但过程中曾单独拿到封面或歌词，
 * 则把已拿到的部分推出去，避免「明明有歌词却全清空」。
 */
'use strict';

const { fetchLyricFromSource, getSourcePriority, ALL_SOURCES } = require('./lyric-provider.cjs');
const { fetchSongInfoFromSource, COVER_SOURCES } = require('./song-info-provider.cjs');

const MAX_ATTEMPTS_PER_SOURCE = 3;

function settle(promise) {
  return promise.then(
    value => ({ ok: true, value }),
    () => ({ ok: false, value: undefined })
  );
}

/**
 * @param {object} options
 * @param {string} options.title
 * @param {string} options.artist
 * @param {number} [options.duration]
 * @param {string} [options.sourceOverride] 单曲指定源（合法源名，空串表示未指定）
 * @param {() => boolean} [options.shouldAbort] 代次校验：true 时立即放弃
 * @param {(info:object)=>void} [options.onCover] 封面推送 { coverBase64, duration, album, ... }
 * @param {(result:object)=>void} [options.onLyric] 歌词推送 { rawText, format, source }
 * @param {(message:string)=>void} [options.onError] 全部失败时的提示
 * @param {(message:string)=>void} [options.log]
 * @returns {Promise<object|undefined>} 成功时 { source, attempt, cover, lyric }
 */
async function fetchCoverAndLyrics(options) {
  const {
    title,
    artist = '',
    duration = 0,
    sourceOverride = '',
    shouldAbort = () => false,
    onCover = () => {},
    onLyric = () => {},
    onError = () => {},
    log = () => {}
  } = options || {};

  if (!title || String(title).trim().length === 0) {
    onError('未找到：缺少歌名');
    return undefined;
  }

  // 单曲指定源排最前，其后按全局优先级顺序回退（去重）。
  // 指定源已从回退列表剔除：它自己已独占 3 次尝试，失败后直接切下一个源。
  const priority = getSourcePriority();
  const sources = [];
  if (ALL_SOURCES.includes(sourceOverride)) sources.push(sourceOverride);
  for (const source of priority) {
    if (source !== sourceOverride && !sources.includes(source)) sources.push(source);
  }

  let lastLyric;
  let lastCover;

  for (const source of sources) {
    const supportsCover = COVER_SOURCES.includes(source);
    // 不支持封面的源：封面一项直接视为「不适用」，不阻塞歌词命中
    const coverSkip = Promise.resolve({ ok: true, value: undefined, skipped: true });

    for (let attempt = 1; attempt <= MAX_ATTEMPTS_PER_SOURCE; attempt++) {
      if (shouldAbort()) return undefined;

      const [lyricOutcome, coverOutcome] = await Promise.all([
        settle(fetchLyricFromSource(source, title, artist, duration)),
        supportsCover ? settle(fetchSongInfoFromSource(source, title, artist, duration)) : coverSkip
      ]);

      if (shouldAbort()) return undefined;

      const lyricOk = lyricOutcome.ok && lyricOutcome.value !== undefined;
      const coverOk = coverOutcome.ok && (!supportsCover || coverOutcome.value !== undefined);

      if (lyricOk && lastLyric === undefined) lastLyric = lyricOutcome.value;
      if (coverOutcome.value !== undefined && lastCover === undefined) lastCover = coverOutcome.value;

      if (lyricOk && coverOk) {
        if (coverOutcome.value !== undefined) onCover(coverOutcome.value);
        onLyric(lyricOutcome.value);
        log(`match ok: source=${source} attempt=${attempt}/${MAX_ATTEMPTS_PER_SOURCE} cover=${coverOutcome.value !== undefined}`);
        return { source, attempt, cover: coverOutcome.value, lyric: lyricOutcome.value };
      }

      log(`match miss: source=${source} attempt=${attempt}/${MAX_ATTEMPTS_PER_SOURCE} lyric=${lyricOk} cover=${coverOk || (!supportsCover && 'n/a')}`);
    }
    log(`source exhausted after ${MAX_ATTEMPTS_PER_SOURCE} attempts: ${source}`);
  }

  if (shouldAbort()) return undefined;

  // 兜底：同一轮里两项没能同时成功，但至少拿到过一项 → 推出已成功的部分
  if (lastCover !== undefined || lastLyric !== undefined) {
    log('partial match delivered (no single round got both cover and lyric)');
    if (lastCover !== undefined) onCover(lastCover);
    if (lastLyric !== undefined) onLyric(lastLyric);
    return { source: 'partial', attempt: 0, cover: lastCover, lyric: lastLyric };
  }

  onError(`未找到：所有匹配源重试 ${MAX_ATTEMPTS_PER_SOURCE} 次后仍未命中`);
  return undefined;
}

module.exports = { fetchCoverAndLyrics, MAX_ATTEMPTS_PER_SOURCE };
