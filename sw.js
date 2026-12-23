/* SWAP 입출고 — 서비스 워커 (설치 가능 조건 + 오프라인 대비 + 작업보고 알림)
   서버에 새 파일이 있는지 먼저 확인(no-cache)하고, 실패하거나 1.5초 안에 안 오면 저장해 둔 사본을 쓴다 (v10.41 — 창고처럼 신호가 약하면 흰 화면으로 오래 기다리던 것).
   늦게 온 새 파일은 받는 대로 저장 → 다음에 열 때 새 버전. */
const CACHE = 'swap-v5';   // v10.80 메신저 알림
const NET_WAIT_MS = 1500;
self.addEventListener('install', function (e) { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) { return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); })); })
    .then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  const url = new URL(e.request.url);
  // 우리 사이트의 화면 파일만 다룬다. API(구글)나 CDN은 건드리지 않음.
  if (url.origin !== self.location.origin || e.request.method !== 'GET') return;
  if (/\.(mp4|webm|m4v)$/i.test(url.pathname)) return;   // 영상은 브라우저가 부분 요청(Range)으로 직접 받게 둔다 (캐시 저장 불가)
  const nav = e.request.mode === 'navigate';
  const key = nav ? new Request(url.origin + url.pathname) : e.request;   // 화면(index.html)은 주소 뒤 ?q= 등과 상관없이 한 벌만 저장
  const net = fetch(e.request, { cache: 'no-cache' });
  // 받은 파일 저장 (화면엔 저장이 끝나길 기다리지 않고 바로 줌 · 이 then 이 먼저 등록돼 있어 화면이 읽기 전에 복사본을 뜸) · 저장본을 먼저 줬어도 끝까지 받아 저장
  e.waitUntil(net.then(function (res) { if (res && res.ok) { const copy = res.clone(); return caches.open(CACHE).then(function (c) { return c.put(key, copy); }); } }).catch(function () {}));
  e.respondWith(new Promise(function (resolve) {
    let done = false;
    const give = function (r) { if (!done && r) { done = true; resolve(r); } };
    const cached = function () { return caches.match(key, { ignoreSearch: nav }); };
    const bust = nav && /[?&]r=/.test(url.search);   // ?r= (새 버전 바로 보기 · README) 은 저장본으로 대신하지 않음 (네트워크가 아예 안 되면만)
    const t = bust ? 0 : setTimeout(function () { cached().then(give); }, NET_WAIT_MS);   // 1.5초 안에 안 오면 저장본 (없으면 계속 기다림)
    net.then(function (res) { clearTimeout(t); give(res); },
      function () { clearTimeout(t); cached().then(function (hit) { give(hit || Response.error()); }); });
  }));
});

/* 작업보고 알림 (v10.30 · v10.31): 서버(pushTick)가 암호화해 보낸 {title, body, url, tag} (예: "10월 5일 작업보고를 하지 않은 상태에요! 보고해주세요.")
   내용이 없거나 못 읽으면 기본 문구. 누르면 앱의 업무보고 화면(그 날짜)으로 · 날짜마다 따로 쌓임(tag) */
self.addEventListener('push', function (e) {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = {}; }
  const quiet = !!d && (d.q === 1 || d.q === '1' || d.q === true);   // v10.299 조용히 (서버 0.9.178 q:1 · 밤 9시 뒤 사무직·주간조) = 소리·진동 X · 알림·빨간 숫자는 그대로
  // v10.80 메신저 알림: url './?go=msg&room=방' · 방마다 하나로 쌓임 (tag 'msg-방') · 누르면 그 방
  const msg = typeof d.url === 'string' && /^\.\/\?go=msg&room=\d{1,12}$/.test(d.url);
  const rq = !msg && d.url === './?go=rp_req';   // v10.93 새 품의서 (마스터·부마스터) · 누르면 품의서 목록
  const ws = !msg && !rq && typeof d.url === 'string' && /^\.\/\?go=ws&sv=(swap|swing)$/.test(d.url);   // v10.102 근무 수정 요청·허락·거절 · 누르면 근무배정표
  const nt = !msg && !rq && !ws && typeof d.url === 'string' && /^\.\/\?go=nt&sv=(swap|swing)$/.test(d.url);   // v10.134 새 공지 · 누르면 공지사항
  const dp = !msg && !rq && !ws && !nt && d.url === './?go=dep';   // v10.143 배치 사진 안 올림 (SWING 관리자 이상) · 누르면 사진 기록 배치 탭
  const cp = !msg && !rq && !ws && !nt && !dp && typeof d.url === 'string' && /^\.\/\?go=cmp(_adm)?(&id=\d{1,12})?$/.test(d.url);   // v10.147 민원 (새 민원 = 담당 · 확인 필요 = SWING 관리자 이상) · 누르면 민원 화면
  const ot = !msg && !rq && !ws && !nt && !dp && !cp && d.url === './?go=out';   // v10.177 출고완료 안 찍은 기기 (SWAP 관리자 이상 · 매일 17시) · 누르면 SWAP 출고준비완료 목록
  const url = msg || rq || ws || nt || dp || cp || ot ? d.url : ((typeof d.url === 'string' && /^\.\/\?go=report(&d=\d{4}-\d{2}-\d{2})?$/.test(d.url)) ? d.url : './?go=report');   // 우리 앱 안 주소만
  const m = msg && d.m && typeof d.m === 'object' && typeof d.m.text === 'string' && Number(d.m.id) > 0 && Number(d.m.room) > 0 && ('./?go=msg&room=' + Number(d.m.room)) === d.url ? d.m : null;   // v10.92 새 글 (서버 0.9.22 · 짧은 글만) → 방 저장본에 미리
  if (msg) e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (l) { l.forEach(function (c) { try { c.postMessage(m ? { badge: 1, m: m } : { badge: 1 }); } catch (x) {} }); if (m && !l.length) return msgCache(m); }).catch(function () {}));   // v10.89 열린 앱 = 탭 빨간 숫자 바로 · v10.92 앱이 열려 있으면 앱이, 닫혀 있으면 여기서 저장본에   // v10.89 열린 앱 = 탭 빨간 숫자 바로
  if (nt) e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (l) { l.forEach(function (c) { try { c.postMessage({ nt: 1 }); } catch (x) {} }); }).catch(function () {}));   // v10.134 열린 앱 = 공지 숫자 바로
  const kind = msg ? 'msg' : nt ? 'nt' : rq ? 'rq' : ws ? 'ws' : dp ? 'dep' : cp ? 'cmp' : 'report', room = msg ? Number(String(d.url).split('room=')[1]) || 0 : 0;
  if (!quiet) e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (l) { l.forEach(function (c) { try { c.postMessage({ ring: kind, room: room }); } catch (x) {} }); }).catch(function () {}));   // v10.299 조용히 = 안 보냄 (옛 앱도 안 울림)   // v10.140 켜져 있는 앱 = 앱이 직접 크게 울림 (알림 점검에서 끔/켬)
  e.waitUntil(self.registration.showNotification(String(d.title || (cp ? '민원' : dp ? '배치 사진 안 올림' : nt ? '공지사항' : ws ? '근무배정표' : rq ? '새 품의서' : (msg ? 'S&P 워크+ · 대화' : 'S&P 워크+ · 작업보고'))).slice(0, 80), {
    body: String(d.body || (cp ? '민원 소식이 있어요.' : dp ? '배치 사진을 안 올린 작업자가 있어요.' : nt ? '새 공지가 올라왔어요.' : msg ? '새 메시지가 왔어요.' : ws ? '근무 수정 요청 소식이 있어요.' : rq ? '새 품의서가 올라왔어요.' : '아직 작업보고를 안 했어요. 눌러서 업무보고를 보내 주세요.')).slice(0, 200),
    icon: 'icon-192.png', badge: 'badge-96.png',   /* 11/07 상단바 작은 아이콘 = 흰 모양 + 투명 (안드로이드가 하얀 네모로 보이던 것) */ tag: String(d.tag || (cp ? 'cmp' : dp ? 'dep' : nt ? 'nt' : ws ? 'ws' : rq ? 'rp-req' : 'report-remind')).slice(0, 40), renotify: true,
    vibrate: quiet ? undefined : [500, 200, 500, 200, 500, 200, 900], requireInteraction: /Android|iPhone|iPad|iPod/.test((self.navigator && self.navigator.userAgent) || ''), silent: quiet,   /* v10.299 조용히 = 진동 칸 없음 (silent 와 같이 주면 브라우저가 거절) */   /* 검토 고침: PC = 쌓이지 않게 */   /* v10.140 더 세게: 긴 진동 · 누를 때까지 남김 (폰·브라우저가 받는 만큼) */
    data: { url: url }
  }));
});
/* v10.92 앱이 닫혀 있을 때: IndexedDB swapkv/big 'msgr:방' (앱 v10.91 방 저장본) 끝 글 = 이 글의 바로 앞 글이면 덧붙임 (최근 50개) · 저장본 없거나 빈 칸이면 안 건드림 */
function msgCache(m) {
  return new Promise(function (res) {
    let r; try { r = indexedDB.open('swapkv', 1); } catch (x) { res(); return; }
    r.onupgradeneeded = function () { try { r.transaction.abort(); } catch (x) {} };
    r.onerror = r.onblocked = function () { res(); };
    r.onsuccess = function () {
      const db = r.result, fin = function () { try { db.close(); } catch (x) {} res(); };
      try {
        const tx = db.transaction('big', 'readwrite'), st = tx.objectStore('big'), k = 'msgr:' + Number(m.room), g = st.get(k);
        g.onsuccess = function () {
          let c = null; try { c = g.result ? JSON.parse(g.result) : null; } catch (x) { c = null; }
          if (!c || !Array.isArray(c.msgs) || !c.room) return;
          const last = c.msgs.length ? c.msgs[c.msgs.length - 1].id : 0;
          if (last !== Number(m.prev)) return;
          const o = { id: Number(m.id), by: Number(m.by) || null, name: String(m.name || ''), at: Number(m.at) || Date.now(), sys: false, text: String(m.text) };
          if (m.re && Number(m.re.id) > 0) o.re = m.re;
          c.msgs.push(o); if (c.msgs.length > 50) { c.msgs = c.msgs.slice(-50); c.more = true; } c.room.last = o.id;
          st.put(JSON.stringify(c), k);
        };
        tx.oncomplete = tx.onerror = tx.onabort = fin;
      } catch (x) { fin(); }
    };
    setTimeout(res, 3000);
  });
}
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  const rel = (e.notification.data && e.notification.data.url) || './?go=report', url = new URL(rel, self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (w.url.indexOf(self.registration.scope) === 0 && 'focus' in w) { try { w.postMessage({ go: /[?&]go=msg&/.test(url) ? 'msg' : (/[?&]go=rp_req(&|$)/.test(url) ? 'rp_req' : (/[?&]go=ws&/.test(url) ? 'ws' : (/[?&]go=nt&/.test(url) ? 'nt' : (/[?&]go=dep(&|$)/.test(url) ? 'dep' : (/[?&]go=cmp_adm(&|$)/.test(url) ? 'cmp_adm' : (/[?&]go=cmp(&|$)/.test(url) ? 'cmp' : (/[?&]go=out(&|$)/.test(url) ? 'out' : 'report'))))))), url: url }); } catch (x) {} return w.focus(); }
    }
    return self.clients.openWindow ? self.clients.openWindow(url) : null;
  }));
});
