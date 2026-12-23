/* 워크+ HEIC 미리보기 워커 (v10.287 · 주인 12/23 "Heic 파일도 그냥 미리보기") — 볼 때만 바꿈 · 원본·서버는 그대로
   받는 것 {buf: 원본 ArrayBuffer, max: 긴 쪽 최대 px} → 주는 것 {ok:1, blob: JPG, w, h} (OffscreenCanvas 없으면 {ok:1, px: 줄인 RGBA, w, h}) · 못 하면 {ok:0}
   줄이기 = 이 워커 안에서 (큰 그림판 안 만듦 · 아이폰 그림판 한도) · 투명한 곳 = 흰 바탕 · 3천만 화소 넘는 사진 = 못 함 (메모리)
   사진 한 장 = 워커 하나 (앱이 끝나면 닫음 = 메모리 돌려줌) · libheif.js·libheif.wasm = libheif-js 1.23.7 그대로 (LGPL-3.0 · README.txt) */
var DONE = false;
function fail() { if (DONE) return; DONE = true; try { self.postMessage({ ok: 0 }); } catch (e) {} }
self.onerror = function () { fail(); return true; };
self.onunhandledrejection = function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); fail(); };
try { importScripts('libheif.js'); } catch (e) { fail(); }
/* 넓이 평균으로 줄이기 + 흰 바탕 (src = W×H RGBA → w×h RGBA) */
function shrink(src, W, H, w, h) {
  var out = new Uint8ClampedArray(w * h * 4), acc = new Float64Array(w * 4), cnt = new Float64Array(w), cx = new Int32Array(W), x, y, dy = 0, i, j, a;
  for (x = 0; x < W; x++) cx[x] = Math.min(w - 1, Math.floor(x * w / W));
  function flush(row) { for (var q = 0; q < w; q++) { var n = cnt[q] || 1, o = (row * w + q) * 4; out[o] = acc[q * 4] / n; out[o + 1] = acc[q * 4 + 1] / n; out[o + 2] = acc[q * 4 + 2] / n; out[o + 3] = 255; } acc.fill(0); cnt.fill(0); }
  for (y = 0; y < H; y++) {
    var ny = Math.min(h - 1, Math.floor(y * h / H)); if (ny !== dy) { flush(dy); dy = ny; }
    for (x = 0, i = y * W * 4; x < W; x++, i += 4) { j = cx[x]; a = src[i + 3] / 255;
      if (a >= 1) { acc[j * 4] += src[i]; acc[j * 4 + 1] += src[i + 1]; acc[j * 4 + 2] += src[i + 2]; }
      else { acc[j * 4] += src[i] * a + 255 * (1 - a); acc[j * 4 + 1] += src[i + 1] * a + 255 * (1 - a); acc[j * 4 + 2] += src[i + 2] * a + 255 * (1 - a); }
      cnt[j]++; }
  }
  flush(dy); return out;
}
self.onmessage = function (e) {
  var d = e.data || {}, max = Math.max(64, Math.min(4096, Number(d.max) || 2048)), ims = null;
  if (typeof libheif !== 'function') { fail(); return; }
  var M = { locateFile: function (f) { return f; }, print: function () {}, printErr: function () {}, onAbort: function () { fail(); } };
  new Promise(function (ok) { M.onRuntimeInitialized = ok; libheif(M); })
    .then(function () {
      ims = new M.HeifDecoder().decode(new Uint8Array(d.buf)); d.buf = null;
      if (!ims || !ims.length) throw new Error('none');
      var im = ims.filter(function (x) { return x.is_primary && x.is_primary(); })[0] || ims[0], W = im.get_width(), H = im.get_height();
      if (!(W > 0 && H > 0) || W * H > 30000000) throw new Error('size');
      return new Promise(function (ok, no) { im.display({ data: new Uint8ClampedArray(W * H * 4), width: W, height: H }, function (o) { if (o && o.data) ok(o); else no(new Error('decode')); }); });
    })
    .then(function (o) {
      if (ims) ims.forEach(function (x) { try { x.free(); } catch (er) {} }); ims = null;
      var W = o.width, H = o.height, k = Math.min(1, max / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
      var px = shrink(o.data, W, H, w, h); o = null;
      if (typeof OffscreenCanvas !== 'function') { DONE = true; self.postMessage({ ok: 1, px: px.buffer, w: w, h: h }, [px.buffer]); return; }
      var c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0);
      return c.convertToBlob({ type: 'image/jpeg', quality: 0.86 }).then(function (b) { if (DONE) return; DONE = true; self.postMessage({ ok: 1, blob: b, w: w, h: h }); });
    })
    .catch(function () { fail(); });
};
