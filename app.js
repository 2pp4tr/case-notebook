/* ============================================================
   사건 수첩 · Case Notebook  —  app.js
   Supabase(라이브) / localStorage(데모) 두 가지 백엔드로 동작합니다.
   빌드 도구 없이 정적 호스팅에서 바로 실행됩니다.
   ============================================================ */
(function () {
  'use strict';

  /* ---------------- config & tiny utils ---------------- */
  var CFG = Object.assign(
    {
      supabaseUrl: '',
      supabaseAnonKey: '',
      emailDomain: 'casebook.app',
      appName: '사건 수첩',
      allowDemo: true
    },
    window.CASEBOOK_CONFIG || {}
  );

  var BUCKET = 'clue-images';
  var DEMO_KEY = 'casebook.demo.v1';
  var ACTIVE_KEY = 'casebook.activeCase';
  var AUTH_MODE_KEY = 'casebook.authMode';

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtDateTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  }
  function relTime(iso) {
    if (!iso) return '';
    var t = new Date(iso).getTime();
    if (isNaN(t)) return '';
    var diff = Date.now() - t;
    if (diff < 60000) return '방금';
    if (diff < 3600000) return Math.floor(diff / 60000) + '분 전';
    if (diff < 86400000) return Math.floor(diff / 3600000) + '시간 전';
    if (diff < 604800000) return Math.floor(diff / 86400000) + '일 전';
    return fmtDate(iso);
  }
  function localInputValue(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function initialOf(name) {
    var s = String(name || '?').trim();
    return s ? s.charAt(0).toUpperCase() : '?';
  }
  function uid() {
    if (window.crypto && crypto.randomUUID) { try { return crypto.randomUUID(); } catch (e) {} }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function slugName(username) { return String(username || '').toLowerCase().replace(/[^a-z0-9_]/g, ''); }
  function parseTags(v) {
    if (Array.isArray(v)) return v.filter(Boolean);
    return String(v || '')
      .split(/[,#]/)
      .map(function (t) { return t.trim(); })
      .filter(function (t) { return t.length > 0 && t.length <= 24; })
      .slice(0, 8);
  }
  function debounce(fn, ms) {
    var t;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }
  function caseNumber(id) {
    var s = String(id || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
    return pad2((h % 89) + 10);
  }

  function friendlyError(msg) {
    var m = String(msg || '');
    if (/row-level security|violates row-level/i.test(m)) return '이 사건에 접근할 권한이 없습니다. 참여 상태를 확인해 주세요.';
    if (/JWT|jwt|token is expired|invalid claim/i.test(m)) return '로그인이 만료되었습니다. 새로고침 후 다시 로그인해 주세요.';
    if (/permission denied/i.test(m)) return '권한이 없습니다. supabase/schema.sql을 다시 실행해 주세요.';
    if (/duplicate key|already exists/i.test(m)) return '이미 존재하는 값입니다.';
    if (/Bucket not found/i.test(m)) return '사진 저장소(clue-images)가 없습니다. schema.sql을 실행해 주세요.';
    if (/AUTH_REQUIRED/.test(m)) return '로그인이 필요합니다.';
    if (/INVITE_NOT_FOUND/.test(m)) return '초대 코드를 찾을 수 없습니다. 코드를 다시 확인해 주세요.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return '서버에 연결하지 못했습니다. 네트워크를 확인해 주세요.';
    return m;
  }

  function toast(msg, type) {
    msg = friendlyError(msg);
    var wrap = $('#toasts');
    if (!wrap) return;
    var el = document.createElement('div');
    el.className = 'toast' + (type === 'err' ? ' err' : '');
    el.innerHTML = '<svg class="ic"><use href="#' + (type === 'err' ? 'i-close' : 'i-check') + '"></use></svg><span>' + esc(msg) + '</span>';
    wrap.appendChild(el);
    setTimeout(function () {
      el.classList.add('out');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, type === 'err' ? 5200 : 3400);
  }

  function copyText(text) {
    function done() { toast('복사했습니다 · ' + text); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallback(); });
    } else { fallback(); }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('복사하지 못했습니다. 코드를 직접 선택해 주세요.', 'err'); }
      document.body.removeChild(ta);
    }
  }

  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\//.test(file.type)) { reject(new Error('이미지 파일만 올릴 수 있습니다.')); return; }
      if (file.size > 10 * 1024 * 1024) { reject(new Error('사진은 10MB 이하만 올릴 수 있습니다.')); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var max = 1400;
          var w = img.naturalWidth, h = img.naturalHeight;
          if (w > max || h > max) {
            var r = Math.min(max / w, max / h);
            w = Math.round(w * r); h = Math.round(h * r);
          }
          var canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          canvas.toBlob(function (blob) {
            URL.revokeObjectURL(url);
            if (!blob) { reject(new Error('사진을 처리하지 못했습니다.')); return; }
            resolve(blob);
          }, 'image/jpeg', 0.8);
        } catch (e) {
          URL.revokeObjectURL(url);
          reject(e);
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('이 사진 형식은 미리보기를 만들 수 없습니다. JPG/PNG로 저장해 다시 시도해 주세요.'));
      };
      img.src = url;
    });
  }

  /* ---------------- app state ---------------- */
  var S = {
    mode: 'demo',
    api: null,
    supabase: null,
    user: null,
    profile: { username: '', nickname: '' },
    cases: [],
    members: [],
    profiles: {},
    counts: {},
    activeCaseId: null,
    clues: [],
    memos: [],
    comments: {},
    filter: 'all',
    tab: 'cases',
    clueQuery: '',
    authMode: 'login',
    pendingImage: null,
    confirmAction: null,
    unsub: null,
    installPrompt: null
  };

  /* ============================================================
     DEMO BACKEND  (localStorage)
     ============================================================ */
  function seedDemo() {
    var now = Date.now();
    var iso = function (msAgo) { return new Date(now - msAgo).toISOString(); };
    var uidMe = 'u_chichi', uidGray = 'u_gray', uidCrane = 'u_crane';
    var c1 = 'c_dawn_library', c2 = 'c_red_garden';
    return {
      version: 1,
      users: [
        { id: uidMe, username: 'chichi', pass: 'demo1234', nickname: '치치' },
        { id: uidGray, username: 'graycoat', pass: 'demo1234', nickname: '회색 코트' },
        { id: uidCrane, username: 'papercrane', pass: 'demo1234', nickname: '종이학' }
      ],
      session: null,
      profiles: {
        u_chichi: { id: uidMe, username: 'chichi', nickname: '치치' },
        u_gray: { id: uidGray, username: 'graycoat', nickname: '회색 코트' },
        u_crane: { id: uidCrane, username: 'papercrane', nickname: '종이학' }
      },
      cases: [
        {
          id: c1, title: '새벽 두 시의 도서관',
          description: '폐관 후 사라진 사서. 마지막 목격은 2층 열람실이었다.',
          invite_code: 'K7QM2P', owner_id: uidMe, created_at: iso(1000 * 60 * 60 * 30)
        },
        {
          id: c2, title: '붉은 정원의 초대장',
          description: '이름 없는 초대장이 도착한 날, 정원의 장미가 모두 잘려 있었다.',
          invite_code: 'R3DX9A', owner_id: uidCrane, created_at: iso(1000 * 60 * 60 * 6)
        }
      ],
      members: [
        { case_id: c1, user_id: uidMe, role: 'owner', joined_at: iso(1000 * 60 * 60 * 30) },
        { case_id: c1, user_id: uidGray, role: 'member', joined_at: iso(1000 * 60 * 60 * 26) },
        { case_id: c1, user_id: uidCrane, role: 'member', joined_at: iso(1000 * 60 * 60 * 20) },
        { case_id: c2, user_id: uidCrane, role: 'owner', joined_at: iso(1000 * 60 * 60 * 6) },
        { case_id: c2, user_id: uidMe, role: 'member', joined_at: iso(1000 * 60 * 60 * 4) }
      ],
      clues: [
        {
          id: 'cl_umbrella', case_id: c1, title: '젖지 않은 우산',
          description: '현관 우산꽂이에 있던 피해자의 우산. 그날 밤 9시부터 비가 내렸는데 우산살과 손잡이가 완전히 말라 있었다. 누군가 실내에서만 쓴 우산이거나, 비를 피해 들어온 사람이 우산을 바꿔 놓은 것이다.',
          found_at: iso(1000 * 60 * 60 * 24 + 1000 * 60 * 40), found_place: '1층 현관 우산꽂이',
          tags: ['피해자', '현관', '비'], importance: 4, image_path: null,
          created_by: uidGray, author_name: '회색 코트', created_at: iso(1000 * 60 * 60 * 23)
        },
        {
          id: 'cl_plan', case_id: c1, title: '열람실 평면도',
          description: '관리실 책상 서랍에서 나온 손으로 그린 평면도. 비상구 옆 서가 한 곳만 붉은 펜으로 동그라미가 쳐져 있다. 그 서가는 지도·지리 코너로, 사서가 마지막으로 있던 자리이기도 하다.',
          found_at: iso(1000 * 60 * 60 * 22), found_place: '1층 관리실 책상 서랍',
          tags: ['도면', '열람실', '비상구'], importance: 3,
          image_path: 'assets/demo-plan.svg', image_url: 'assets/demo-plan.svg',
          created_by: uidMe, author_name: '치치', created_at: iso(1000 * 60 * 60 * 21)
        },
        {
          id: 'cl_record', case_id: c1, title: '23:07의 대출 기록',
          description: '폐관 시각은 22:00인데, 23:07에 청구기호 813.6-K가 대출 처리되어 있다. 반납함이 아니라 서가에서 직접 꺼낸 흔적. 그런데 813.6-K는 추리 소설이 아니라 지도 코너의 청구기호다.',
          found_at: iso(1000 * 60 * 60 * 20), found_place: '대출 기록 단말기',
          tags: ['기록', '청구기호', '23:07'], importance: 5, image_path: null,
          created_by: uidCrane, author_name: '종이학', created_at: iso(1000 * 60 * 60 * 19)
        }
      ],
      memos: [
        {
          id: 'm_umbrella', case_id: c1, clue_id: 'cl_umbrella',
          title: '우산은 알리바이다',
          body: '비가 오는데 우산이 젖지 않았다면, 피해자는 밤에 밖으로 나가지 않았다. 아니면 누군가 우산을 실내로 옮겨 놓았거나. 두 경우 모두 2층 열람실 비상구 쪽을 먼저 봐야 한다.',
          created_by: uidGray, author_name: '회색 코트', created_at: iso(1000 * 60 * 60 * 18)
        },
        {
          id: 'm_callnum', case_id: c1, clue_id: 'cl_record',
          title: '청구기호는 일부러 틀렸다',
          body: '813.6-K는 추리 소설 서가가 아니라 지도 코너 번호다. 23시에 도서관에 남아 있던 사람이 지도 코너로 향했다는 뜻. 평면도에 동그라미 쳐진 서가와 같은 곳이다.',
          created_by: uidMe, author_name: '치치', created_at: iso(1000 * 60 * 60 * 15)
        }
      ],
      comments: [
        {
          id: 'cm_1', case_id: c1, memo_id: 'm_umbrella',
          body: '비상구 쪽 CCTV는 23시부터 꺼져 있었다고 관리인이 말했어요. 그 시간에 도서관에 있던 사람은 관리인뿐이라는 뜻이죠.',
          created_by: uidMe, author_name: '치치', created_at: iso(1000 * 60 * 60 * 16)
        },
        {
          id: 'cm_2', case_id: c1, memo_id: 'm_umbrella',
          body: '관리인 진술이 사실이라면, 23:07 대출 기록은 관리인이 올린 걸 수도 있겠네요. 확인해 볼까요?',
          created_by: uidCrane, author_name: '종이학', created_at: iso(1000 * 60 * 60 * 14)
        }
      ],
      images: {}
    };
  }

  function DemoApi() {
    this.data = null;
    this.storageHandler = null;
    this.memHandler = null;
    this.load();
  }

  DemoApi.prototype.load = function () {
    var raw = null;
    try { raw = localStorage.getItem(DEMO_KEY); } catch (e) {}
    if (raw) {
      try { this.data = JSON.parse(raw); } catch (e) { this.data = null; }
    }
    if (!this.data || !this.data.cases) { this.data = seedDemo(); this.save(); }
    if (!this.data.images) this.data.images = {};
    return this.data;
  };

  DemoApi.prototype.save = function () {
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify(this.data));
    } catch (e) {
      // 저장 공간이 부족하면 사진만 빼고 저장하고, 이번 세션 동안은 메모리에 유지한다.
      var imgs = this.data.images;
      this.data.images = {};
      try { localStorage.setItem(DEMO_KEY, JSON.stringify(this.data)); } catch (e2) {}
      this.data.images = imgs;
      toast('저장 공간이 부족해 사진은 이번 세션에만 보입니다.', 'err');
    }
  };

  DemoApi.prototype.profileToUser = function (p) {
    return p ? { id: p.id, username: p.username, nickname: p.nickname } : null;
  };

  DemoApi.prototype.getSession = function () {
    var id = this.data.session;
    if (!id) return Promise.resolve(null);
    var p = this.data.profiles[id];
    return Promise.resolve(p ? this.profileToUser(p) : null);
  };

  DemoApi.prototype.signIn = function (username, password) {
    var d = this.data;
    var u = null;
    for (var i = 0; i < d.users.length; i++) {
      if (d.users[i].username.toLowerCase() === username.toLowerCase()) { u = d.users[i]; break; }
    }
    if (!u) return Promise.reject(new Error('등록되지 않은 아이디입니다. 회원가입 탭에서 새로 만들 수 있어요.'));
    if (u.pass !== password) return Promise.reject(new Error('비밀번호가 맞지 않습니다.'));
    d.session = u.id;
    if (!d.profiles[u.id]) d.profiles[u.id] = { id: u.id, username: u.username, nickname: u.nickname };
    this.save();
    return Promise.resolve(this.profileToUser(d.profiles[u.id]));
  };

  DemoApi.prototype.signUp = function (username, nickname, password) {
    var d = this.data;
    for (var i = 0; i < d.users.length; i++) {
      if (d.users[i].username.toLowerCase() === username.toLowerCase()) {
        return Promise.reject(new Error('이미 사용 중인 아이디입니다.'));
      }
    }
    var id = 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    var u = { id: id, username: username, pass: password, nickname: nickname };
    d.users.push(u);
    d.profiles[id] = { id: id, username: username, nickname: nickname };
    d.session = id;
    this.save();
    return Promise.resolve(this.profileToUser(d.profiles[id]));
  };

  DemoApi.prototype.signOut = function () {
    this.data.session = null;
    this.save();
    return Promise.resolve();
  };

  DemoApi.prototype.ensureProfile = function () { return Promise.resolve(); };

  DemoApi.prototype.loadCases = function () {
    var d = this.data;
    var counts = {};
    d.clues.forEach(function (c) { counts[c.case_id] = counts[c.case_id] || { clues: 0, memos: 0 }; counts[c.case_id].clues++; });
    d.memos.forEach(function (m) { counts[m.case_id] = counts[m.case_id] || { clues: 0, memos: 0 }; counts[m.case_id].memos++; });
    return Promise.resolve({
      cases: d.cases.slice().sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); }),
      members: d.members.slice(),
      profiles: d.profiles,
      counts: counts
    });
  };

  DemoApi.prototype.createCase = function (payload) {
    var d = this.data;
    var code;
    do {
      code = '';
      var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      for (var i = 0; i < 6; i++) code += abc.charAt(Math.floor(Math.random() * abc.length));
    } while (d.cases.some(function (c) { return c.invite_code === code; }));
    var row = {
      id: 'c_' + uid(), title: payload.title, description: payload.description || '',
      invite_code: code, owner_id: S.user.id, created_at: new Date().toISOString()
    };
    d.cases.push(row);
    d.members.push({ case_id: row.id, user_id: S.user.id, role: 'owner', joined_at: row.created_at });
    this.save();
    return Promise.resolve(row);
  };

  DemoApi.prototype.joinCase = function (code) {
    var d = this.data;
    var found = null;
    for (var i = 0; i < d.cases.length; i++) {
      if (d.cases[i].invite_code.toUpperCase() === String(code).trim().toUpperCase()) { found = d.cases[i]; break; }
    }
    if (!found) return Promise.reject(new Error('초대 코드를 찾을 수 없습니다. 코드를 다시 확인해 주세요.'));
    var exists = d.members.some(function (m) { return m.case_id === found.id && m.user_id === S.user.id; });
    if (!exists) {
      d.members.push({ case_id: found.id, user_id: S.user.id, role: 'member', joined_at: new Date().toISOString() });
      this.save();
    }
    return Promise.resolve(found);
  };

  DemoApi.prototype.listMembers = function (caseId) {
    var d = this.data;
    var list = d.members.filter(function (m) { return m.case_id === caseId; }).map(function (m) {
      var p = d.profiles[m.user_id] || { nickname: '탐정', username: '' };
      return { case_id: m.case_id, user_id: m.user_id, role: m.role, nickname: p.nickname, username: p.username };
    });
    return Promise.resolve(list);
  };

  DemoApi.prototype.listClues = function (caseId) {
    var d = this.data;
    return Promise.resolve(d.clues.filter(function (c) { return c.case_id === caseId; })
      .slice().sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); }));
  };

  DemoApi.prototype.addClue = function (row) {
    var d = this.data;
    var full = Object.assign({
      id: 'cl_' + uid(), case_id: row.case_id, title: row.title, description: row.description || '',
      found_at: row.found_at || null, found_place: row.found_place || '', tags: row.tags || [],
      importance: row.importance || 1, image_path: row.image_path || null, image_url: row.image_url || null,
      created_by: S.user.id, author_name: S.profile.nickname || S.profile.username,
      created_at: new Date().toISOString()
    }, {});
    d.clues.push(full);
    this.save();
    return Promise.resolve(full);
  };

  DemoApi.prototype.deleteClue = function (id) {
    var d = this.data;
    d.clues = d.clues.filter(function (c) { return c.id !== id; });
    d.memos.forEach(function (m) { if (m.clue_id === id) m.clue_id = null; });
    this.save();
    return Promise.resolve();
  };

  DemoApi.prototype.listMemos = function (caseId) {
    var d = this.data;
    return Promise.resolve(d.memos.filter(function (m) { return m.case_id === caseId; })
      .slice().sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); }));
  };

  DemoApi.prototype.addMemo = function (row) {
    var d = this.data;
    var full = Object.assign({
      id: 'm_' + uid(), case_id: row.case_id, clue_id: row.clue_id || null,
      title: row.title || '', body: row.body, created_by: S.user.id,
      author_name: S.profile.nickname || S.profile.username, created_at: new Date().toISOString()
    }, {});
    d.memos.push(full);
    this.save();
    return Promise.resolve(full);
  };

  DemoApi.prototype.deleteMemo = function (id) {
    var d = this.data;
    d.memos = d.memos.filter(function (m) { return m.id !== id; });
    d.comments = d.comments.filter(function (c) { return c.memo_id !== id; });
    this.save();
    return Promise.resolve();
  };

  DemoApi.prototype.listComments = function (caseId) {
    var d = this.data;
    return Promise.resolve(d.comments.filter(function (c) { return c.case_id === caseId; })
      .slice().sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); }));
  };

  DemoApi.prototype.addComment = function (row) {
    var d = this.data;
    var full = {
      id: 'cm_' + uid(), case_id: row.case_id, memo_id: row.memo_id, body: row.body,
      created_by: S.user.id, author_name: S.profile.nickname || S.profile.username,
      created_at: new Date().toISOString()
    };
    d.comments.push(full);
    this.save();
    return Promise.resolve(full);
  };

  DemoApi.prototype.deleteComment = function (id) {
    this.data.comments = this.data.comments.filter(function (c) { return c.id !== id; });
    this.save();
    return Promise.resolve();
  };

  DemoApi.prototype.uploadImage = function (blob, caseId) {
    var self = this;
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var dataUrl = String(reader.result);
        var path = 'demo/' + caseId + '/' + uid() + '.jpg';
        self.data.images[path] = dataUrl;
        self.save();
        resolve(path);
      };
      reader.onerror = function () { reject(new Error('사진을 읽지 못했습니다.')); };
      reader.readAsDataURL(blob);
    });
  };

  DemoApi.prototype.publicUrl = function (path) {
    if (!path) return '';
    if (/^(https?:|data:|assets\/|\.)/.test(path)) return path;
    return this.data.images[path] || '';
  };

  DemoApi.prototype.deleteImage = function (path) {
    if (!path) return Promise.resolve();
    if (this.data.images[path]) {
      delete this.data.images[path];
      this.save();
    }
    return Promise.resolve();
  };

  DemoApi.prototype.subscribe = function (caseId, handlers) {
    var self = this;
    this.unsubscribe();
    this.storageHandler = debounce(function (e) {
      if (e.key !== DEMO_KEY || !e.newValue) return;
      self.load();
      if (handlers.onSync) handlers.onSync();
    }, 120);
    window.addEventListener('storage', this.storageHandler);
    return function () { self.unsubscribe(); };
  };

  DemoApi.prototype.unsubscribe = function () {
    if (this.storageHandler) {
      window.removeEventListener('storage', this.storageHandler);
      this.storageHandler = null;
    }
  };

  DemoApi.prototype.resetDemo = function () {
    this.data = seedDemo();
    this.save();
    return Promise.resolve();
  };

  /* ============================================================
     LIVE BACKEND  (Supabase)
     ============================================================ */
  function LiveApi(sb) {
    this.sb = sb;
    this.channel = null;
  }

  LiveApi.prototype.mapAuthError = function (err) {
    var m = String((err && err.message) || err || '');
    if (/Invalid login credentials/i.test(m)) return new Error('아이디 또는 비밀번호가 맞지 않습니다.');
    if (/Email not confirmed/i.test(m)) return new Error('이메일 확인이 켜져 있습니다. Supabase에서 Confirm email을 꺼 주세요.');
    if (/already registered|already been registered/i.test(m)) return new Error('이미 사용 중인 아이디입니다.');
    if (/Password should be at least/i.test(m)) return new Error('비밀번호는 6자 이상이어야 합니다.');
    if (/rate limit|too many/i.test(m)) return new Error('시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.');
    if (/fetch|network|Failed to load/i.test(m)) return new Error('서버에 연결하지 못했습니다. 네트워크와 Supabase 설정을 확인해 주세요.');
    return new Error(m || '알 수 없는 오류가 발생했습니다.');
  };

  LiveApi.prototype.mapUser = function (u) {
    if (!u) return null;
    var md = u.user_metadata || {};
    var fallback = (u.email || '').split('@')[0];
    return {
      id: u.id,
      username: md.username || fallback,
      nickname: md.nickname || md.username || fallback
    };
  };

  LiveApi.prototype.getSession = function () {
    var self = this;
    return this.sb.auth.getSession().then(function (res) {
      var session = res && res.data ? res.data.session : null;
      if (!session || !session.user) return null;
      return self.mapUser(session.user);
    }).catch(function () { return null; });
  };

  LiveApi.prototype.signIn = function (username, password) {
    var self = this;
    return this.sb.auth.signInWithPassword({
      email: slugName(username) + '@' + CFG.emailDomain,
      password: password
    }).then(function (res) {
      if (res.error) throw self.mapAuthError(res.error);
      return self.mapUser(res.data.user);
    }, function (err) { throw self.mapAuthError(err); });
  };

  LiveApi.prototype.signUp = function (username, nickname, password) {
    var self = this;
    return this.sb.auth.signUp({
      email: slugName(username) + '@' + CFG.emailDomain,
      password: password,
      options: { data: { username: slugName(username), nickname: nickname } }
    }).then(function (res) {
      if (res.error) throw self.mapAuthError(res.error);
      var user = self.mapUser(res.data.user);
      if (!res.data.session) {
        // 이메일 확인이 켜져 있으면 세션이 없다. 가입은 되었으므로 로그인 안내.
        throw new Error('가입은 완료됐지만 바로 로그인되지 않았습니다. Supabase Authentication에서 “Confirm email”을 끄면 아이디만으로 로그인됩니다.');
      }
      return user;
    }, function (err) { throw self.mapAuthError(err); });
  };

  LiveApi.prototype.signOut = function () {
    this.unsubscribe();
    return this.sb.auth.signOut().then(function () {}, function () {});
  };

  LiveApi.prototype.ensureProfile = function (profile) {
    // 트리거가 없어도 프로필을 채워 둔다(이미 있으면 무시).
    return this.sb.from('profiles').upsert({
      id: profile.id, username: profile.username, nickname: profile.nickname
    }, { onConflict: 'id' }).then(function () {}, function () {});
  };

  LiveApi.prototype.loadCases = function () {
    var sb = this.sb;
    return Promise.all([
      sb.from('cases').select('*').order('created_at', { ascending: false }),
      sb.from('case_members').select('case_id,user_id,role'),
      sb.from('profiles').select('id,username,nickname'),
      sb.from('clues').select('case_id'),
      sb.from('memos').select('case_id')
    ]).then(function (res) {
      var c = res[0], m = res[1], p = res[2], cl = res[3], me = res[4];
      if (c.error) throw new Error(c.error.message);
      var counts = {};
      var bump = function (rows, key) {
        (rows || []).forEach(function (r) {
          counts[r.case_id] = counts[r.case_id] || { clues: 0, memos: 0 };
          counts[r.case_id][key]++;
        });
      };
      bump(cl.data, 'clues');
      bump(me.data, 'memos');
      var profiles = {};
      (p.data || []).forEach(function (row) { profiles[row.id] = row; });
      return {
        cases: c.data || [],
        members: m.data || [],
        profiles: profiles,
        counts: counts
      };
    });
  };

  LiveApi.prototype.createCase = function (payload) {
    var self = this;
    return this.sb.from('cases').insert({
      title: payload.title,
      description: payload.description || '',
      owner_id: S.user.id
    }).select('*').single().then(function (res) {
      if (res.error) throw new Error(res.error.message);
      var row = res.data;
      // 트리거가 멤버를 넣어 주지만, 혹시 모를 경우를 대비해 한 번 더 시도한다.
      self.sb.from('case_members').insert({
        case_id: row.id, user_id: S.user.id, role: 'owner'
      }).then(function () {}, function () {});
      return row;
    });
  };

  LiveApi.prototype.joinCase = function (code) {
    return this.sb.rpc('join_case', { p_invite: String(code).trim() }).then(function (res) {
      if (res.error) {
        var msg = String(res.error.message || '');
        if (/INVITE_NOT_FOUND/i.test(msg)) throw new Error('초대 코드를 찾을 수 없습니다. 코드를 다시 확인해 주세요.');
        throw new Error(msg);
      }
      var row = Array.isArray(res.data) ? res.data[0] : res.data;
      if (!row) throw new Error('초대 코드를 찾을 수 없습니다.');
      return row;
    });
  };

  LiveApi.prototype.listMembers = function (caseId) {
    var sb = this.sb;
    return sb.from('case_members').select('case_id,user_id,role').eq('case_id', caseId).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      var rows = res.data || [];
      var ids = rows.map(function (r) { return r.user_id; });
      if (!ids.length) return rows;
      return sb.from('profiles').select('id,username,nickname').in('id', ids).then(function (p) {
        var map = {};
        (p.data || []).forEach(function (x) { map[x.id] = x; });
        return rows.map(function (r) {
          var pf = map[r.user_id] || {};
          return {
            case_id: r.case_id, user_id: r.user_id, role: r.role,
            nickname: pf.nickname || '탐정', username: pf.username || ''
          };
        });
      });
    });
  };

  LiveApi.prototype.listClues = function (caseId) {
    return this.sb.from('clues').select('*').eq('case_id', caseId)
      .order('created_at', { ascending: false })
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
        return res.data || [];
      });
  };

  LiveApi.prototype.addClue = function (row) {
    return this.sb.from('clues').insert(row).select('*').single().then(function (res) {
      if (res.error) throw new Error(res.error.message);
      return res.data;
    });
  };

  LiveApi.prototype.deleteClue = function (id) {
    return this.sb.from('clues').delete().eq('id', id).then(function (res) {
      if (res.error) throw new Error(res.error.message);
    });
  };

  LiveApi.prototype.listMemos = function (caseId) {
    return this.sb.from('memos').select('*').eq('case_id', caseId)
      .order('created_at', { ascending: false })
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
        return res.data || [];
      });
  };

  LiveApi.prototype.addMemo = function (row) {
    return this.sb.from('memos').insert(row).select('*').single().then(function (res) {
      if (res.error) throw new Error(res.error.message);
      return res.data;
    });
  };

  LiveApi.prototype.deleteMemo = function (id) {
    return this.sb.from('memos').delete().eq('id', id).then(function (res) {
      if (res.error) throw new Error(res.error.message);
    });
  };

  LiveApi.prototype.listComments = function (caseId) {
    return this.sb.from('memo_comments').select('*').eq('case_id', caseId)
      .order('created_at', { ascending: true })
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
        return res.data || [];
      });
  };

  LiveApi.prototype.addComment = function (row) {
    return this.sb.from('memo_comments').insert(row).select('*').single().then(function (res) {
      if (res.error) throw new Error(res.error.message);
      return res.data;
    });
  };

  LiveApi.prototype.deleteComment = function (id) {
    return this.sb.from('memo_comments').delete().eq('id', id).then(function (res) {
      if (res.error) throw new Error(res.error.message);
    });
  };

  LiveApi.prototype.uploadImage = function (blob, caseId) {
    var ext = 'jpg';
    var path = caseId + '/' + uid() + '.' + ext;
    return this.sb.storage.from(BUCKET).upload(path, blob, {
      cacheControl: '3600', contentType: blob.type || 'image/jpeg', upsert: false
    }).then(function (res) {
      if (res.error) {
        var m = String(res.error.message || '');
        if (/policy|permission|row-level/i.test(m)) {
          throw new Error('사진 업로드 권한이 없습니다. schema.sql의 Storage 정책을 실행했는지 확인해 주세요.');
        }
        throw new Error(m);
      }
      return path;
    });
  };

  LiveApi.prototype.publicUrl = function (path) {
    if (!path) return '';
    if (/^(https?:|data:|assets\/|\.)/.test(path)) return path;
    var res = this.sb.storage.from(BUCKET).getPublicUrl(path);
    return (res && res.data && res.data.publicUrl) || '';
  };

  LiveApi.prototype.deleteImage = function (path) {
    if (!path) return Promise.resolve();
    return this.sb.storage.from(BUCKET).remove([path]).then(function () {}, function () {});
  };

  LiveApi.prototype.subscribe = function (caseId, handlers) {
    var self = this;
    this.unsubscribe();
    var ch = this.sb.channel('casebook-' + caseId);
    function relay(kind) {
      return function (payload) { handlers.onChange(kind, payload); };
    }
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'clues', filter: 'case_id=eq.' + caseId }, relay('clues'));
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'memos', filter: 'case_id=eq.' + caseId }, relay('memos'));
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'memo_comments', filter: 'case_id=eq.' + caseId }, relay('comments'));
    ch.subscribe(function (status) {
      setLiveState(status === 'SUBSCRIBED', status);
    });
    this.channel = ch;
    return function () { self.unsubscribe(); };
  };

  LiveApi.prototype.unsubscribe = function () {
    if (this.channel) {
      try { this.sb.removeChannel(this.channel); } catch (e) {}
      this.channel = null;
    }
  };

  LiveApi.prototype.resetDemo = function () { return Promise.resolve(); };

  /* ============================================================
     boot / mode
     ============================================================ */
  function setLiveState(on, status) {
    var dot = $('#liveDot');
    var label = $('#liveLabel');
    if (!dot) return;
    if (S.mode === 'demo') {
      dot.classList.remove('is-live');
      label.textContent = '데모';
      dot.title = '데모 모드 — 이 브라우저에만 저장됩니다';
      return;
    }
    if (on) {
      dot.classList.add('is-live');
      label.textContent = '실시간';
      dot.title = '실시간 동기화 중';
    } else {
      dot.classList.remove('is-live');
      label.textContent = status === 'CLOSED' ? '연결 끊김' : '연결 중';
      dot.title = 'Supabase Realtime: ' + (status || '연결 중');
    }
  }

  function detectMode() {
    var url = String(CFG.supabaseUrl || '').trim();
    var key = String(CFG.supabaseAnonKey || '').trim();
    var forcedDemo = /[?&]demo=1/.test(location.search);
    if (forcedDemo) return 'demo';
    if (!url || !key) return 'demo';
    if (!window.supabase || !window.supabase.createClient) return 'demo';
    return 'live';
  }

  function boot() {
    bindGlobalEvents();
    bindForms();
    bindAuth();
    startTypewriter();

    S.mode = detectMode();
    var banner = $('#demoBanner');

    if (S.mode === 'demo') {
      S.api = new DemoApi();
      banner.hidden = false;
      $('#demoBannerText').textContent = (String(CFG.supabaseUrl || '').trim() && !window.supabase)
        ? 'Supabase 스크립트를 불러오지 못해 데모 모드로 실행합니다. 기록은 이 브라우저에만 저장돼요.'
        : '데모 모드로 실행 중입니다. 기록은 이 브라우저에만 저장되고, 동료 탐정과는 공유되지 않아요.';
      $('#setupNow').textContent = '현재: 데모 모드 (config.js에 Supabase URL·anon key가 없습니다)';
      setLiveState(false);
    } else {
      try {
        S.supabase = window.supabase.createClient(CFG.supabaseUrl.trim(), CFG.supabaseAnonKey.trim(), {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
        });
        S.api = new LiveApi(S.supabase);
        banner.hidden = true;
        $('#setupNow').textContent = '현재: Supabase 연결됨 · ' + CFG.supabaseUrl.trim();
        setLiveState(false, 'connecting');
      } catch (e) {
        S.mode = 'demo';
        S.api = new DemoApi();
        banner.hidden = false;
        $('#demoBannerText').textContent = 'Supabase 초기화에 실패해 데모 모드로 실행합니다.';
        $('#setupNow').textContent = '현재: 데모 모드 (Supabase 초기화 실패: ' + e.message + ')';
        setLiveState(false);
      }
    }

    S.api.getSession().then(function (user) {
      if (user) return enterApp(user);
      showAuth();
    }).catch(function () { showAuth(); }).then(function () {
      document.body.classList.remove('is-loading');
    });

    window.addEventListener('online', function () {
      $('#offlineBanner').hidden = true;
      if (S.user && S.activeCaseId) loadCaseData(S.activeCaseId, true);
    });
    window.addEventListener('offline', function () {
      $('#offlineBanner').hidden = false;
    });
    if (!navigator.onLine) $('#offlineBanner').hidden = false;

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      S.installPrompt = e;
      var row = $('#installRow');
      if (row) row.hidden = false;
    });
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }

  function showAuth() {
    S.user = null;
    $('#appShell').hidden = true;
    $('#authScreen').hidden = false;
    document.title = CFG.appName + ' · Case Notebook';
    if (S.mode === 'live') {
      $('#authNote').innerHTML = '아이디는 영문·숫자 3~20자. 이메일 주소는 필요 없습니다.';
    }
    var demoBtn = $('#demoEnterBtn');
    if (demoBtn) demoBtn.hidden = S.mode !== 'demo';
    setTimeout(function () {
      var el = $('#authUsername');
      if (el && window.innerWidth > 860) el.focus();
    }, 120);
  }

  function enterApp(user) {
    S.user = user;
    S.profile = { username: user.username || '', nickname: user.nickname || user.username || '탐정' };
    if (S.api.ensureProfile) S.api.ensureProfile(Object.assign({ id: user.id }, S.profile));
    $('#authScreen').hidden = true;
    $('#appShell').hidden = false;
    $('#meName').textContent = S.profile.nickname;
    $('#meAvatar').textContent = initialOf(S.profile.nickname);
    $('#memoAvatar').textContent = initialOf(S.profile.nickname);
    $('#memoComposerName').textContent = S.profile.nickname;

    var saved = null;
    try { saved = localStorage.getItem(ACTIVE_KEY); } catch (e) {}
    return loadCases().then(function () {
      var exists = S.cases.some(function (c) { return c.id === saved; });
      if (exists) return selectCase(saved, { keepTab: true });
      setTab('cases');
    }).catch(function (err) {
      toast(err.message || '사건을 불러오지 못했습니다.', 'err');
      setTab('cases');
    });
  }

  /* ============================================================
     data loading
     ============================================================ */
  function loadCases() {
    return S.api.loadCases().then(function (res) {
      S.cases = res.cases || [];
      S.members = res.members || [];
      S.profiles = res.profiles || {};
      S.counts = res.counts || {};
      renderCases();
      renderCaseChrome();
    });
  }

  function loadCaseData(caseId, silent) {
    if (!caseId) return Promise.resolve();
    var c = findCase(caseId);
    if (!c) return Promise.resolve();
    return Promise.all([
      S.api.listClues(caseId),
      S.api.listMemos(caseId),
      S.api.listComments(caseId),
      S.api.listMembers(caseId)
    ]).then(function (res) {
      S.clues = res[0] || [];
      S.memos = res[1] || [];
      var byMemo = {};
      (res[2] || []).forEach(function (cm) {
        byMemo[cm.memo_id] = byMemo[cm.memo_id] || [];
        byMemo[cm.memo_id].push(cm);
      });
      S.comments = byMemo;
      S.members = S.members.filter(function (m) { return m.case_id !== caseId; }).concat(res[3] || []);
      renderClues();
      renderMemos();
      renderCaseChrome();
      if (!silent) refreshCounts();
    }).catch(function (err) {
      toast(err.message || '사건 내용을 불러오지 못했습니다.', 'err');
    });
  }

  function refreshCounts() {
    var counts = S.counts[S.activeCaseId] || { clues: 0, memos: 0 };
    counts.clues = S.clues.length;
    counts.memos = S.memos.length;
    S.counts[S.activeCaseId] = counts;
    renderCases();
  }

  function findCase(id) {
    for (var i = 0; i < S.cases.length; i++) if (S.cases[i].id === id) return S.cases[i];
    return null;
  }

  function activeCase() { return findCase(S.activeCaseId); }

  function selectCase(id, opts) {
    opts = opts || {};
    S.activeCaseId = id;
    S.clueQuery = '';
    var searchInput = $('#clueSearch');
    if (searchInput) searchInput.value = '';
    try { localStorage.setItem(ACTIVE_KEY, id); } catch (e) {}
    if (S.unsub) { S.unsub(); S.unsub = null; }
    var c = findCase(id);
    if (!c) { setTab('cases'); return Promise.resolve(); }
    return loadCaseData(id).then(function () {
      S.unsub = S.api.subscribe(id, {
        onChange: onRealtime,
        onSync: function () { loadCaseData(id, true); }
      });
      if (!opts.keepTab) setTab('clues');
      renderCaseChrome();
    });
  }

  /* ============================================================
     realtime
     ============================================================ */
  function onRealtime(kind, payload) {
    var type = payload.eventType || payload.type;
    var row = payload.new || {};
    var old = payload.old || {};

    if (kind === 'clues') {
      if (type === 'INSERT') {
        if (!row.id || S.clues.some(function (c) { return c.id === row.id; })) return;
        S.clues.unshift(row);
        renderClues();
        refreshCounts();
        if (row.created_by !== S.user.id) {
          toast('새 단서 · ' + (row.title || '단서'));
          flashCard('[data-clue="' + row.id + '"]');
        }
      } else if (type === 'UPDATE') {
        S.clues = S.clues.map(function (c) { return c.id === row.id ? row : c; });
        renderClues();
      } else if (type === 'DELETE') {
        S.clues = S.clues.filter(function (c) { return c.id !== old.id; });
        renderClues();
        refreshCounts();
        if (!$('#modalClueView').hidden) closeModal($('#modalClueView'));
      }
    }

    if (kind === 'memos') {
      if (type === 'INSERT') {
        if (!row.id || S.memos.some(function (m) { return m.id === row.id; })) return;
        S.memos.unshift(row);
        renderMemos();
        refreshCounts();
        if (row.created_by !== S.user.id) {
          toast('새 추론 · ' + (row.title || row.author_name || '동료'));
          flashCard('[data-memo="' + row.id + '"]');
        }
      } else if (type === 'UPDATE') {
        S.memos = S.memos.map(function (m) { return m.id === row.id ? row : m; });
        renderMemos();
      } else if (type === 'DELETE') {
        S.memos = S.memos.filter(function (m) { return m.id !== old.id; });
        delete S.comments[old.id];
        renderMemos();
        refreshCounts();
      }
    }

    if (kind === 'comments') {
      if (type === 'INSERT') {
        var list = S.comments[row.memo_id] || (S.comments[row.memo_id] = []);
        if (list.some(function (c) { return c.id === row.id; })) return;
        list.push(row);
        list.sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); });
        renderComments(row.memo_id);
        if (row.created_by !== S.user.id) toast('새 의견이 도착했습니다');
      } else if (type === 'UPDATE') {
        var l2 = S.comments[row.memo_id] || [];
        for (var i = 0; i < l2.length; i++) if (l2[i].id === row.id) l2[i] = row;
        renderComments(row.memo_id);
      } else if (type === 'DELETE') {
        var mid = old.memo_id;
        if (mid && S.comments[mid]) {
          S.comments[mid] = S.comments[mid].filter(function (c) { return c.id !== old.id; });
          renderComments(mid);
        }
      }
    }
  }

  function flashCard(sel) {
    var el = $(sel);
    if (!el) return;
    el.classList.add('is-new');
    setTimeout(function () { el.classList.remove('is-new'); }, 620);
  }

  /* ============================================================
     rendering — cases
     ============================================================ */
  function renderCases() {
    var list = $('#casesList');
    var empty = $('#casesEmpty');
    if (!list) return;
    var rows = S.cases.slice();
    if (S.filter === 'mine') {
      rows = rows.filter(function (c) { return c.owner_id === S.user.id; });
    }
    $('#casesSub').textContent = S.filter === 'mine'
      ? '내가 만든 사건만 모아 봅니다.'
      : '참여 중인 사건 ' + S.cases.length + '건.';

    if (!rows.length) {
      list.innerHTML = '';
      empty.hidden = false;
      var isMine = S.filter === 'mine';
      $('#casesEmptyTitle').textContent = isMine ? '내가 만든 사건이 없습니다' : '아직 사건 파일이 없습니다';
      $('#casesEmptyText').textContent = isMine
        ? '새 사건을 열면 초대 코드가 생기고, 동료 탐정을 부를 수 있어요.'
        : '첫 사건을 만들거나, 동료에게 받은 초대 코드로 참여해 보세요.';
      return;
    }
    empty.hidden = true;

    list.innerHTML = rows.map(function (c) {
      var isOwner = c.owner_id === S.user.id;
      var members = S.members.filter(function (m) { return m.case_id === c.id; });
      var count = S.counts[c.id] || { clues: 0, memos: 0 };
      var avatars = members.slice(0, 3).map(function (m) {
        var nm = m.nickname || (S.profiles[m.user_id] && S.profiles[m.user_id].nickname) || '탐정';
        return '<span class="avatar" title="' + esc(nm) + '">' + esc(initialOf(nm)) + '</span>';
      }).join('');
      var more = members.length > 3 ? '<span class="avatar" title="외 ' + (members.length - 3) + '명">+' + (members.length - 3) + '</span>' : '';
      return '' +
        '<div class="case-card" role="button" tabindex="0" data-act="open-case-detail" data-id="' + esc(c.id) + '" aria-label="' + esc(c.title) + ' 사건 열기">' +
          '<div class="cc-top">' +
            '<span class="cc-no">CASE FILE · ' + caseNumber(c.id) + '</span>' +
            '<span class="cc-role' + (isOwner ? ' is-owner' : '') + '">' + (isOwner ? '내가 만든 사건' : '참여 중') + '</span>' +
          '</div>' +
          '<h3>' + esc(c.title) + '</h3>' +
          '<p class="cc-desc">' + esc(c.description || '설명이 아직 없습니다.') + '</p>' +
          '<div class="cc-stats">' +
            '<span>단서 <b>' + count.clues + '</b></span>' +
            '<span>추론 <b>' + count.memos + '</b></span>' +
            '<span>탐정 <b>' + members.length + '</b></span>' +
          '</div>' +
          '<div class="cc-foot">' +
            '<span class="cc-invite">초대 <b>' + esc(c.invite_code || '—') + '</b></span>' +
            '<span class="member-stack">' + avatars + more +
              '<button type="button" class="cc-copy" data-act="copy-invite" data-code="' + esc(c.invite_code || '') + '">' +
                '<svg class="ic"><use href="#i-copy"></use></svg>코드 복사</button>' +
            '</span>' +
          '</div>' +
        '</div>';
    }).join('');
  }

  /* ============================================================
     rendering — case chrome (headers)
     ============================================================ */
  function renderCaseChrome() {
    var c = activeCase();
    var inCase = !!c;
    var members = c ? S.members.filter(function (m) { return m.case_id === c.id; }) : [];

    ['clue', 'memo'].forEach(function (key) {
      var title = $('#' + key + 'CaseTitle');
      if (title) title.textContent = inCase ? c.title : '사건을 선택하세요';
      var meta = $('#' + key + 'CaseMeta');
      if (!meta) return;
      if (!inCase) {
        meta.innerHTML = '<span class="chip">사건 탭에서 사건을 먼저 골라 주세요.</span>';
      } else {
        var stack = members.slice(0, 5).map(function (m) {
          var nm = m.nickname || '탐정';
          return '<span class="avatar" title="' + esc(nm) + '">' + esc(initialOf(nm)) + '</span>';
        }).join('');
        meta.innerHTML =
          '<span class="invite-chip">초대 ' + esc(c.invite_code || '—') +
            '<button type="button" data-act="copy-invite" data-code="' + esc(c.invite_code || '') + '" aria-label="초대 코드 복사">' +
            '<svg class="ic"><use href="#i-copy"></use></svg></button></span>' +
          '<span class="chip"><span class="member-stack">' + stack + '</span> 탐정 ' + members.length + '명</span>' +
          '<span class="chip"><svg class="ic"><use href="#i-clue"></use></svg>단서 ' + S.clues.length + '</span>' +
          '<span class="chip"><svg class="ic"><use href="#i-memo"></use></svg>추론 ' + S.memos.length + '</span>';
      }
    });

    ['clue', 'memo'].forEach(function (key) {
      var sw = $('#' + key + 'SwitchBtn');
      if (sw) sw.hidden = !inCase;
    });
    var addBtn = $('#clueAddBtn');
    if (addBtn) { addBtn.hidden = !inCase; addBtn.disabled = !inCase; }
    var toolbar = $('#clueToolbar');
    if (toolbar) toolbar.hidden = !inCase;
    var composer = $('#memoForm');
    if (composer) composer.hidden = !inCase;
    $('#clueCaseHead').style.opacity = inCase ? '1' : '.75';
    $('#memoCaseHead').style.opacity = inCase ? '1' : '.75';
  }

  /* ============================================================
     rendering — clues
     ============================================================ */
  function clueImage(clue) {
    if (clue.image_url) return clue.image_url;
    if (clue.image_path) return S.api.publicUrl(clue.image_path);
    return '';
  }

  function importanceDots(n) {
    var out = '<span class="imp" title="중요도 ' + n + '">';
    for (var i = 1; i <= 5; i++) out += '<i class="' + (i <= n ? 'on' : '') + '"></i>';
    return out + '</span>';
  }

  function canManage(row) {
    if (!row) return false;
    if (row.created_by === S.user.id) return true;
    var c = activeCase();
    return !!(c && c.owner_id === S.user.id);
  }

  function renderClues() {
    var wrap = $('#cluesList');
    var empty = $('#cluesEmpty');
    if (!wrap) return;
    var c = activeCase();
    if (!c) {
      wrap.innerHTML = '';
      empty.hidden = false;
      $('#cluesEmptyTitle').textContent = '아직 사건을 고르지 않았습니다';
      $('#cluesEmptyText').textContent = '사건 탭에서 참여 중인 사건을 열면 그 사건의 단서 보드가 나타납니다.';
      $('#clueCount').textContent = '';
      $('#clueEmptyAddBtn').hidden = true;
      var noCaseSwitch = $('#clueEmptySwitchBtn');
      noCaseSwitch.hidden = false;
      noCaseSwitch.textContent = '사건 목록으로';
      return;
    }

    var q = S.clueQuery.trim().toLowerCase();
    var rows = S.clues.filter(function (cl) {
      if (!q) return true;
      var hay = [cl.title, cl.found_place, cl.description].concat(cl.tags || []).join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    $('#clueCount').textContent = q
      ? rows.length + ' / ' + S.clues.length + '건'
      : '단서 ' + S.clues.length + '건';

    if (!rows.length) {
      wrap.innerHTML = '';
      empty.hidden = false;
      if (S.clues.length && q) {
        $('#cluesEmptyTitle').textContent = '검색 결과가 없습니다';
        $('#cluesEmptyText').textContent = '다른 단어로 찾아보거나 검색어를 지워 보세요.';
        $('#clueEmptyAddBtn').hidden = true;
        $('#clueEmptySwitchBtn').hidden = true;
      } else {
        $('#cluesEmptyTitle').textContent = '첫 단서를 기록해 보세요';
        $('#cluesEmptyText').textContent = '사진과 발견 장소, 중요도를 남기면 동료들이 같은 그림을 그릴 수 있어요.';
        $('#clueEmptyAddBtn').hidden = false;
        var otherCaseBtn = $('#clueEmptySwitchBtn');
        otherCaseBtn.hidden = false;
        otherCaseBtn.textContent = '다른 사건 보기';
      }
      return;
    }
    empty.hidden = true;

    wrap.innerHTML = rows.map(function (cl) {
      var img = clueImage(cl);
      var tags = (cl.tags || []).slice(0, 4).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('');
      var media = img
        ? '<div class="clue-media" data-act="open-lightbox" data-clue="' + esc(cl.id) + '">' +
            '<img src="' + esc(img) + '" alt="' + esc(cl.title) + ' 사진" loading="lazy" />' +
            '<span class="zoom-hint"><svg class="ic"><use href="#i-zoom"></use></svg>확대</span>' +
          '</div>'
        : '<div class="clue-no-img"><svg class="ic"><use href="#i-image"></use></svg></div>';
      return '' +
        '<article class="clue" data-clue="' + esc(cl.id) + '" data-act="open-clue-view" role="button" tabindex="0">' +
          media +
          '<div class="clue-body">' +
            '<div class="clue-top">' +
              '<h3>' + esc(cl.title) + '</h3>' + importanceDots(cl.importance || 1) +
            '</div>' +
            (cl.description ? '<p class="clue-desc">' + esc(cl.description) + '</p>' : '') +
            (tags ? '<div class="clue-tags">' + tags + '</div>' : '') +
            '<div class="clue-meta">' +
              (cl.found_at ? '<span><svg class="ic"><use href="#i-clock"></use></svg>' + fmtDateTime(cl.found_at) + '</span>' : '') +
              (cl.found_place ? '<span><svg class="ic"><use href="#i-pin"></use></svg>' + esc(cl.found_place) + '</span>' : '') +
              '<span class="clue-author">' + esc(cl.author_name || '탐정') + '</span>' +
            '</div>' +
          '</div>' +
        '</article>';
    }).join('');
  }

  function renderClueView(cl) {
    if (!cl) return;
    var img = clueImage(cl);
    var tags = (cl.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('');
    var body = '' +
      '<div class="cv-headline">' +
        '<h4 id="clueViewTitleText">' + esc(cl.title) + '</h4>' +
        '<div class="cv-imp">' + importanceDots(cl.importance || 1) +
          '<span>중요도 ' + (cl.importance || 1) + '/5</span></div>' +
      '</div>' +
      (img ? '<div class="cv-media" data-act="open-lightbox" data-clue="' + esc(cl.id) + '" role="button" tabindex="0" aria-label="사진 확대">' +
        '<img src="' + esc(img) + '" alt="' + esc(cl.title) + ' 사진" />' +
        '<span class="zoom-hint" style="opacity:1"><svg class="ic"><use href="#i-zoom"></use></svg>확대</span></div>' : '') +
      '<div class="cv-facts">' +
        '<div class="cv-fact"><dt><svg class="ic"><use href="#i-clock"></use></svg>발견 시각</dt><dd>' + (cl.found_at ? fmtDateTime(cl.found_at) : '—') + '</dd></div>' +
        '<div class="cv-fact"><dt><svg class="ic"><use href="#i-pin"></use></svg>발견 장소</dt><dd>' + (cl.found_place ? esc(cl.found_place) : '—') + '</dd></div>' +
      '</div>' +
      (cl.description ? '<p class="cv-desc">' + esc(cl.description) + '</p>' : '') +
      (tags ? '<div class="cv-tags">' + tags + '</div>' : '') +
      '<div class="cv-foot">' +
        '<span class="cv-by">기록 <b>' + esc(cl.author_name || '탐정') + '</b> · ' + fmtDateTime(cl.created_at) + '</span>' +
        '<span style="display:flex;gap:8px;flex-wrap:wrap">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="memo-from-clue" data-clue="' + esc(cl.id) + '">' +
            '<svg class="ic"><use href="#i-memo"></use></svg>이 단서로 추론</button>' +
          (canManage(cl) ? '<button type="button" class="btn btn-danger btn-sm" data-act="delete-clue" data-clue="' + esc(cl.id) + '">' +
            '<svg class="ic"><use href="#i-trash"></use></svg>삭제</button>' : '') +
        '</span>' +
      '</div>';
    $('#clueViewBody').innerHTML = body;
    $('#clueViewTitle').textContent = '단서 상세';
    $('#clueViewEyebrow').textContent = 'EVIDENCE · CASE ' + caseNumber(activeCase() ? activeCase().id : '');
    openModal('modalClueView');
  }

  /* ============================================================
     rendering — memos & comments
     ============================================================ */
  function renderMemos() {
    var wrap = $('#memosList');
    var empty = $('#memosEmpty');
    if (!wrap) return;
    var c = activeCase();
    if (!c) {
      wrap.innerHTML = '';
      empty.hidden = false;
      empty.querySelector('h3').textContent = '아직 사건을 고르지 않았습니다';
      empty.querySelector('p').textContent = '사건 탭에서 사건을 열면 추론 보드가 나타납니다.';
      var btn = $('#memoEmptyBtn');
      if (btn) { btn.textContent = '사건 목록으로'; btn.setAttribute('data-act', 'switch-case'); }
      return;
    }

    renderMemoOptions();

    if (!S.memos.length) {
      wrap.innerHTML = '';
      empty.hidden = false;
      empty.querySelector('h3').textContent = '아직 추론이 없습니다';
      empty.querySelector('p').textContent = '첫 번째 가설을 남겨 보세요. 동료들의 의견이 여기에 이어집니다.';
      var b2 = $('#memoEmptyBtn');
      if (b2) { b2.textContent = '추론 쓰기'; b2.setAttribute('data-act', 'focus-memo'); }
      return;
    }
    empty.hidden = true;

    wrap.innerHTML = S.memos.map(function (m) {
      var linked = null;
      if (m.clue_id) {
        for (var i = 0; i < S.clues.length; i++) if (S.clues[i].id === m.clue_id) linked = S.clues[i];
      }
      var comments = S.comments[m.id] || [];
      return '' +
        '<article class="memo" data-memo="' + esc(m.id) + '">' +
          '<div class="memo-head">' +
            '<span class="avatar">' + esc(initialOf(m.author_name || '탐정')) + '</span>' +
            '<div class="memo-who"><b>' + esc(m.author_name || '탐정') + '</b><time datetime="' + esc(m.created_at) + '">' + fmtDateTime(m.created_at) + ' · ' + relTime(m.created_at) + '</time></div>' +
            '<div class="memo-actions">' +
              (canManage(m) ? '<button type="button" data-act="delete-memo" data-memo="' + esc(m.id) + '" aria-label="추론 삭제"><svg class="ic"><use href="#i-trash"></use></svg></button>' : '') +
            '</div>' +
          '</div>' +
          (m.title ? '<h4>' + esc(m.title) + '</h4>' : '') +
          '<div class="memo-body">' + esc(m.body) + '</div>' +
          (linked ? '<button type="button" class="memo-link" data-act="open-clue-from-memo" data-clue="' + esc(linked.id) + '">' +
            '<svg class="ic"><use href="#i-clue"></use></svg><span>단서 · ' + esc(linked.title) + '</span></button>' : '') +
          '<div class="comments" id="comments-' + esc(m.id) + '">' + commentsHtml(m.id) + '</div>' +
        '</article>';
    }).join('');
  }

  function commentsHtml(memoId) {
    var list = S.comments[memoId] || [];
    var items = list.map(function (cm) {
      return '<div class="comment" data-comment="' + esc(cm.id) + '">' +
        '<span class="avatar">' + esc(initialOf(cm.author_name || '탐정')) + '</span>' +
        '<div class="comment-main"><b>' + esc(cm.author_name || '탐정') + '</b>' +
        '<time datetime="' + esc(cm.created_at) + '">' + relTime(cm.created_at) + '</time>' +
        '<p>' + esc(cm.body) + '</p></div></div>';
    }).join('');
    if (!items) items = '<p class="no-comments">아직 의견이 없습니다. 첫 의견을 남겨 보세요.</p>';
    return items +
      '<form class="comment-form" data-comment-form="' + esc(memoId) + '">' +
        '<input type="text" name="body" maxlength="500" placeholder="의견 남기기" autocomplete="off" aria-label="의견" />' +
        '<button type="submit" aria-label="의견 보내기"><svg class="ic"><use href="#i-check"></use></svg></button>' +
      '</form>';
  }

  function renderComments(memoId) {
    var host = document.getElementById('comments-' + memoId);
    if (!host) return;
    var active = document.activeElement;
    var keep = '';
    if (active && active.closest && host.contains(active) && active.name === 'body') keep = active.value;
    host.innerHTML = commentsHtml(memoId);
    if (keep) {
      var input = host.querySelector('input[name="body"]');
      if (input) { input.value = keep; }
    }
  }

  function renderMemoOptions() {
    var sel = $('#memoClue');
    if (!sel) return;
    var prev = sel.value;
    var opts = '<option value="">관련 단서 없음</option>' + S.clues.map(function (cl) {
      return '<option value="' + esc(cl.id) + '">' + esc(cl.title) + '</option>';
    }).join('');
    sel.innerHTML = opts;
    if (prev && S.clues.some(function (cl) { return cl.id === prev; })) sel.value = prev;
  }

  /* ============================================================
     tabs & navigation
     ============================================================ */
  function setTab(tab) {
    S.tab = tab;
    $$('.view').forEach(function (v) { v.hidden = v.getAttribute('data-view') !== tab; });
    $$('.tab').forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-tab') === tab); });
    $$('.tabbar-btn').forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-tab') === tab); });
    if (tab === 'cases') renderCases();
    if (tab === 'clues') { renderClues(); renderCaseChrome(); }
    if (tab === 'memos') { renderMemos(); renderCaseChrome(); }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ============================================================
     modals
     ============================================================ */
  var lastFocus = null;

  function openModal(id) {
    var m = document.getElementById(id);
    if (!m) return;
    lastFocus = document.activeElement;
    m.hidden = false;
    var scroller = m.querySelector('.modal-body');
    if (scroller) scroller.scrollTop = 0;
    document.body.style.overflow = 'hidden';
    var focusable = m.querySelector('input:not([type=hidden]):not([type=file]), textarea, select, button.btn-primary');
    if (focusable) setTimeout(function () { try { focusable.focus({ preventScroll: true }); } catch (e) {} }, 80);
  }

  function closeModal(m) {
    if (!m) return;
    m.hidden = true;
    if (!$$('.modal:not([hidden])').length && $('#lightbox').hidden) {
      document.body.style.overflow = '';
    }
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus({ preventScroll: true }); } catch (e) {} }
  }

  function closeAll() {
    $$('.modal').forEach(function (m) { m.hidden = true; });
    $('#lightbox').hidden = true;
    document.body.style.overflow = '';
  }

  function confirmDelete(text, onOk) {
    $('#confirmText').textContent = text;
    S.confirmAction = onOk;
    openModal('modalConfirm');
  }

  function showFormError(id, msg) {
    var el = document.getElementById(id);
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = friendlyError(msg);
  }

  function setBusy(btn, on) {
    if (!btn) return;
    btn.classList.toggle('is-busy', !!on);
    btn.disabled = !!on;
  }

  /* ============================================================
     auth UI
     ============================================================ */
  function bindAuth() {
    $$('[data-authmode]').forEach(function (b) {
      b.addEventListener('click', function () { setAuthMode(b.getAttribute('data-authmode')); });
    });
    var saved = null;
    try { saved = localStorage.getItem(AUTH_MODE_KEY); } catch (e) {}
    if (saved === 'signup') setAuthMode('signup');
  }

  function setAuthMode(mode) {
    S.authMode = mode;
    var isSignup = mode === 'signup';
    $('#tabLogin').classList.toggle('is-active', !isSignup);
    $('#tabSignup').classList.toggle('is-active', isSignup);
    $('#tabLogin').setAttribute('aria-selected', String(!isSignup));
    $('#tabSignup').setAttribute('aria-selected', String(isSignup));
    $('#fieldNickname').hidden = !isSignup;
    $('#fieldPassword2').hidden = !isSignup;
    $('#authPassword').setAttribute('autocomplete', isSignup ? 'new-password' : 'current-password');
    $('#authSubmit').querySelector('.btn-label').textContent = isSignup ? '수첩 만들기' : '수첩 열기';
    $('#authNote').innerHTML = isSignup
      ? '아이디는 영문·숫자 3~20자. 닉네임은 단서와 추론에 표시됩니다.'
      : '처음이라면 <b>회원가입</b> 탭에서 아이디를 만들 수 있어요. 이메일은 필요 없습니다.';
    showFormError('authError', '');
    try { localStorage.setItem(AUTH_MODE_KEY, mode); } catch (e) {}
  }

  function handleAuthSubmit(e) {
    e.preventDefault();
    var username = $('#authUsername').value.trim();
    var password = $('#authPassword').value;
    var nickname = $('#authNickname').value.trim();
    var password2 = $('#authPassword2').value;
    var isSignup = S.authMode === 'signup';

    showFormError('authError', '');
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      showFormError('authError', '아이디는 영문·숫자 3~20자로 만들어 주세요. (밑줄 사용 가능)');
      return;
    }
    if (password.length < 6) {
      showFormError('authError', '비밀번호는 6자 이상이어야 합니다.');
      return;
    }
    if (isSignup) {
      if (nickname.length < 1) { showFormError('authError', '닉네임을 입력해 주세요.'); return; }
      if (nickname.length > 20) { showFormError('authError', '닉네임은 20자 이하로 입력해 주세요.'); return; }
      if (password !== password2) { showFormError('authError', '비밀번호 확인이 일치하지 않습니다.'); return; }
    }

    var btn = $('#authSubmit');
    setBusy(btn, true);
    var p = isSignup
      ? S.api.signUp(username, nickname, password)
      : S.api.signIn(username, password);

    p.then(function (user) {
      if (!user) throw new Error('로그인 정보를 받지 못했습니다. 다시 시도해 주세요.');
      return enterApp(user);
    }).catch(function (err) {
      showFormError('authError', err.message || '로그인하지 못했습니다.');
    }).then(function () { setBusy(btn, false); });
  }

  /* ============================================================
     forms
     ============================================================ */
  function bindForms() {
    $('#formCase').addEventListener('submit', function (e) {
      e.preventDefault();
      var title = $('#caseTitle').value.trim();
      var desc = $('#caseDesc').value.trim();
      showFormError('caseError', '');
      if (!title) { showFormError('caseError', '사건 이름을 입력해 주세요.'); return; }
      var btn = e.target.querySelector('button[type=submit]');
      setBusy(btn, true);
      S.api.createCase({ title: title, description: desc }).then(function (row) {
        closeModal($('#modalCase'));
        e.target.reset();
        toast('새 사건 파일을 열었습니다');
        return loadCases().then(function () { return selectCase(row.id); });
      }).catch(function (err) {
        showFormError('caseError', err.message || '사건을 만들지 못했습니다.');
      }).then(function () { setBusy(btn, false); });
    });

    $('#formJoin').addEventListener('submit', function (e) {
      e.preventDefault();
      var code = $('#joinCode').value.trim();
      showFormError('joinError', '');
      if (!code) { showFormError('joinError', '초대 코드를 입력해 주세요.'); return; }
      var btn = e.target.querySelector('button[type=submit]');
      setBusy(btn, true);
      S.api.joinCase(code).then(function (row) {
        closeModal($('#modalJoin'));
        e.target.reset();
        toast('사건에 참여했습니다 · ' + (row.title || ''));
        return loadCases().then(function () { return selectCase(row.id); });
      }).catch(function (err) {
        showFormError('joinError', err.message || '참여하지 못했습니다.');
      }).then(function () { setBusy(btn, false); });
    });

    $('#formClue').addEventListener('submit', function (e) {
      e.preventDefault();
      submitClue(e.target);
    });

    $('#memoForm').addEventListener('submit', function (e) {
      e.preventDefault();
      submitMemo(e.target);
    });
  }

  function submitClue(form) {
    var c = activeCase();
    if (!c) { toast('먼저 사건을 선택해 주세요.', 'err'); return; }
    var title = $('#clueTitle').value.trim();
    var place = $('#cluePlace').value.trim();
    var desc = $('#clueDesc').value.trim();
    var tags = parseTags($('#clueTags').value);
    var importance = parseInt($('#clueImportance').value, 10) || 1;
    var dt = $('#clueDatetime').value;
    var parsed = dt ? new Date(dt) : new Date();
    var foundAt = isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();

    showFormError('clueError', '');
    if (!title) { showFormError('clueError', '단서 제목을 입력해 주세요.'); return; }

    var btn = $('#clueSubmit');
    setBusy(btn, true);
    var chain = Promise.resolve(null);
    if (S.pendingImage && S.pendingImage.blob) {
      chain = S.api.uploadImage(S.pendingImage.blob, c.id);
    }
    chain.then(function (path) {
      return S.api.addClue({
        case_id: c.id, title: title, description: desc, found_at: foundAt,
        found_place: place, tags: tags, importance: importance,
        image_path: path, created_by: S.user.id,
        author_name: S.profile.nickname || S.profile.username
      });
    }).then(function (row) {
      if (row && !S.clues.some(function (x) { return x.id === row.id; })) S.clues.unshift(row);
      closeModal($('#modalClue'));
      resetClueForm();
      renderClues();
      refreshCounts();
      toast('단서를 보관했습니다');
      flashCard('[data-clue="' + row.id + '"]');
    }).catch(function (err) {
      showFormError('clueError', err.message || '단서를 저장하지 못했습니다.');
    }).then(function () { setBusy(btn, false); });
  }

  function submitMemo(form) {
    var c = activeCase();
    if (!c) return;
    var body = $('#memoBody').value.trim();
    var title = $('#memoTitle').value.trim();
    var clueId = $('#memoClue').value || null;
    if (!body) { toast('추론 내용을 적어 주세요.', 'err'); $('#memoBody').focus(); return; }
    var btn = form.querySelector('button[type=submit]');
    setBusy(btn, true);
    S.api.addMemo({
      case_id: c.id, clue_id: clueId, title: title, body: body,
      created_by: S.user.id, author_name: S.profile.nickname || S.profile.username
    }).then(function (row) {
      if (row && !S.memos.some(function (m) { return m.id === row.id; })) S.memos.unshift(row);
      form.reset();
      $('#memoClue').value = '';
      renderMemos();
      refreshCounts();
      toast('추론을 남겼습니다');
      flashCard('[data-memo="' + row.id + '"]');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }).catch(function (err) {
      toast(err.message || '추론을 저장하지 못했습니다.', 'err');
    }).then(function () { setBusy(btn, false); });
  }

  function resetClueForm() {
    $('#formClue').reset();
    $('#clueImportance').value = '1';
    setStamp(1);
    $('#clueDatetime').value = localInputValue(new Date());
    clearPendingImage();
  }

  function setStamp(n) {
    $('#clueImportance').value = String(n);
    $$('#clueStamps .stamp').forEach(function (b) {
      var on = Number(b.getAttribute('data-imp')) === n;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', String(on));
    });
    var labels = ['참고할 만함', '흐름을 보여줌', '주목할 단서', '유리한 단서', '결정적 단서'];
    $('#stampLabel').textContent = labels[n - 1] || labels[0];
  }

  function clearPendingImage() {
    if (S.pendingImage && S.pendingImage.url) { try { URL.revokeObjectURL(S.pendingImage.url); } catch (e) {} }
    S.pendingImage = null;
    var input = $('#clueImage');
    if (input) input.value = '';
    $('#clueDropEmpty').hidden = false;
    $('#clueDropPreview').hidden = true;
    var img = $('#cluePreviewImg');
    if (img) img.removeAttribute('src');
  }

  function handleImageFile(file) {
    if (!file) return;
    $('#clueError').hidden = true;
    compressImage(file).then(function (blob) {
      if (S.pendingImage && S.pendingImage.url) { try { URL.revokeObjectURL(S.pendingImage.url); } catch (e) {} }
      S.pendingImage = { blob: blob, name: file.name, url: URL.createObjectURL(blob) };
      var img = $('#cluePreviewImg');
      img.src = S.pendingImage.url;
      $('#clueFileName').textContent = file.name + ' · ' + Math.round(blob.size / 1024) + 'KB';
      $('#clueDropEmpty').hidden = true;
      $('#clueDropPreview').hidden = false;
    }).catch(function (err) {
      showFormError('clueError', err.message || '사진을 불러오지 못했습니다.');
    });
  }

  /* ============================================================
     lightbox
     ============================================================ */
  function openLightbox(clue) {
    if (!clue) return;
    var url = clueImage(clue);
    if (!url) return;
    $('#lightboxImg').src = url;
    $('#lightboxImg').classList.remove('is-zoomed');
    $('#lightboxCap').textContent = (clue.title || '단서 사진') + (clue.found_place ? ' · ' + clue.found_place : '');
    var dl = $('#downloadBtn');
    dl.href = url;
    dl.setAttribute('download', (clue.title || 'clue') + '.jpg');
    $('#lightbox').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  /* ============================================================
     settings
     ============================================================ */
  function renderSettings() {
    var me = S.profile;
    var modePill = S.mode === 'live'
      ? '<span class="mode-pill live">● SUPABASE 연결</span>'
      : '<span class="mode-pill demo">● DEMO</span>';
    var html = '' +
      '<div class="settings-me">' +
        '<span class="avatar">' + esc(initialOf(me.nickname)) + '</span>' +
        '<div><div class="sm-name">' + esc(me.nickname) + '</div>' +
        '<div class="sm-handle">@' + esc(me.username) + '</div></div>' +
        '<div style="margin-left:auto">' + modePill + '</div>' +
      '</div>' +
      '<div class="settings-rows">' +
        '<button type="button" class="settings-row" data-act="open-setup">' +
          '<svg class="ic"><use href="#i-seal"></use></svg>' +
          '<span class="sr-main"><b>Supabase 연결</b><span>' + (S.mode === 'live' ? '연결됨 · 실시간 동기화 사용 중' : '데모 모드 · config.js에 키를 넣으면 실제 공유가 켜집니다') + '</span></span>' +
          '<span class="arrow">›</span>' +
        '</button>' +
        '<button type="button" class="settings-row" id="installRow" data-act="install-app">' +
          '<svg class="ic"><use href="#i-install"></use></svg>' +
          '<span class="sr-main"><b>앱으로 설치</b><span>홈 화면에 추가해 전체 화면으로 사용</span></span>' +
          '<span class="arrow">›</span>' +
        '</button>' +
        (S.mode === 'demo'
          ? '<button type="button" class="settings-row" data-act="reset-demo">' +
              '<svg class="ic"><use href="#i-image"></use></svg>' +
              '<span class="sr-main"><b>데모 데이터 초기화</b><span>예시 사건과 단서를 처음 상태로 되돌립니다</span></span>' +
              '<span class="arrow">›</span>' +
            '</button>'
          : '') +
        '<button type="button" class="settings-row" data-act="logout">' +
          '<svg class="ic"><use href="#i-logout"></use></svg>' +
          '<span class="sr-main"><b>로그아웃</b><span>' + esc(me.nickname) + '님의 수첩을 닫습니다</span></span>' +
          '<span class="arrow">›</span>' +
        '</button>' +
      '</div>' +
      '<p class="setup-now">' + esc(CFG.appName) + ' · ' + (S.mode === 'live' ? 'Supabase' : 'Local demo') + ' · v1.0</p>';
    $('#settingsBody').innerHTML = html;
  }

  async function doLogout() {
    if (S.unsub) { S.unsub(); S.unsub = null; }
    await S.api.signOut();
    S.user = null;
    S.cases = [];
    S.clues = [];
    S.memos = [];
    S.comments = {};
    S.activeCaseId = null;
    closeAll();
    showAuth();
    toast('수첩을 닫았습니다');
  }

  /* ============================================================
     global events
     ============================================================ */
  function bindGlobalEvents() {
    document.addEventListener('click', function (e) {
      var closeEl = e.target.closest && e.target.closest('[data-close]');
      if (closeEl) {
        var modal = closeEl.closest('.modal') || closeEl.closest('.lightbox');
        if (modal) {
          if (modal.classList.contains('lightbox')) {
            modal.hidden = true;
            document.body.style.overflow = '';
            $('#lightboxImg').classList.remove('is-zoomed');
          } else {
            closeModal(modal);
          }
        }
        return;
      }

      var tabBtn = e.target.closest && e.target.closest('[data-tab]');
      if (tabBtn) { setTab(tabBtn.getAttribute('data-tab')); return; }

      var filterBtn = e.target.closest && e.target.closest('[data-filter]');
      if (filterBtn) {
        S.filter = filterBtn.getAttribute('data-filter');
        $$('.seg-btn').forEach(function (b) { b.classList.toggle('is-active', b === filterBtn); b.setAttribute('aria-selected', String(b === filterBtn)); });
        renderCases();
        return;
      }

      var stamp = e.target.closest && e.target.closest('#clueStamps .stamp');
      if (stamp) { setStamp(Number(stamp.getAttribute('data-imp'))); return; }

      var actEl = e.target.closest && e.target.closest('[data-act]');
      if (!actEl) {
        var modalEl = e.target.classList && e.target.classList.contains('modal') ? e.target : null;
        if (modalEl && modalEl.id !== 'modalConfirm') closeModal(modalEl);
        return;
      }
      var act = actEl.getAttribute('data-act');
      var id = actEl.getAttribute('data-id') || actEl.getAttribute('data-clue') || actEl.getAttribute('data-memo');

      if (e.target.closest('.cc-copy')) e.stopPropagation();

      switch (act) {
        case 'open-case':
          showFormError('caseError', '');
          $('#formCase').reset();
          openModal('modalCase');
          break;
        case 'open-join':
          showFormError('joinError', '');
          $('#formJoin').reset();
          openModal('modalJoin');
          break;
        case 'open-clue':
          if (!activeCase()) { setTab('cases'); toast('먼저 사건을 선택해 주세요.', 'err'); return; }
          showFormError('clueError', '');
          resetClueForm();
          openModal('modalClue');
          break;
        case 'open-settings':
          renderSettings();
          openModal('modalSettings');
          break;
        case 'open-setup':
          closeAll();
          openModal('modalSetup');
          break;
        case 'open-case-detail':
          selectCase(id).catch(function (err) { toast(err.message || '사건을 열지 못했습니다.', 'err'); });
          break;
        case 'switch-case':
          setTab('cases');
          break;
        case 'copy-invite':
          e.stopPropagation();
          copyText(actEl.getAttribute('data-code') || '');
          break;
        case 'focus-memo':
          if (!activeCase()) { setTab('cases'); return; }
          if (S.tab !== 'memos') setTab('memos');
          setTimeout(function () { $('#memoBody').focus(); }, 220);
          break;
        case 'open-clue-view': {
          var cl = null;
          for (var i = 0; i < S.clues.length; i++) if (S.clues[i].id === id) cl = S.clues[i];
          if (cl) renderClueView(cl);
          break;
        }
        case 'open-clue-from-memo': {
          var cl2 = null;
          for (var j = 0; j < S.clues.length; j++) if (S.clues[j].id === id) cl2 = S.clues[j];
          if (cl2) renderClueView(cl2);
          break;
        }
        case 'memo-from-clue': {
          closeAll();
          setTab('memos');
          setTimeout(function () {
            var sel = $('#memoClue');
            if (sel) sel.value = id;
            var body = $('#memoBody');
            if (body) body.focus();
          }, 180);
          break;
        }
        case 'open-lightbox': {
          e.stopPropagation();
          var cl3 = null;
          for (var k = 0; k < S.clues.length; k++) if (S.clues[k].id === id) cl3 = S.clues[k];
          if (cl3) openLightbox(cl3);
          break;
        }
        case 'delete-clue': {
          var target = null;
          for (var m1 = 0; m1 < S.clues.length; m1++) if (S.clues[m1].id === id) target = S.clues[m1];
          if (!target) return;
          confirmDelete('“' + target.title + '” 단서를 삭제할까요? 사진과 기록이 함께 사라지며 되돌릴 수 없습니다.', function () {
            S.api.deleteClue(id).then(function () {
              if (target.image_path && target.image_path.indexOf('assets/') !== 0) {
                S.api.deleteImage(target.image_path);
              }
              S.clues = S.clues.filter(function (x) { return x.id !== id; });
              S.memos.forEach(function (m) { if (m.clue_id === id) m.clue_id = null; });
              closeAll();
              renderClues();
              renderMemos();
              refreshCounts();
              toast('단서를 삭제했습니다');
            }).catch(function (err) { toast(err.message || '삭제하지 못했습니다.', 'err'); });
          });
          break;
        }
        case 'delete-memo': {
          var memo = null;
          for (var m2 = 0; m2 < S.memos.length; m2++) if (S.memos[m2].id === id) memo = S.memos[m2];
          if (!memo) return;
          var commentCount = (S.comments[id] || []).length;
          confirmDelete('이 추론을 삭제할까요?' + (commentCount ? ' 달린 의견 ' + commentCount + '개도 함께 사라지며' : '') + ' 되돌릴 수 없습니다.', function () {
            S.api.deleteMemo(id).then(function () {
              S.memos = S.memos.filter(function (x) { return x.id !== id; });
              delete S.comments[id];
              renderMemos();
              refreshCounts();
              toast('추론을 삭제했습니다');
            }).catch(function (err) { toast(err.message || '삭제하지 못했습니다.', 'err'); });
          });
          break;
        }
        case 'logout':
          closeAll();
          doLogout();
          break;
        case 'reset-demo':
          confirmDelete('데모 데이터를 처음 상태로 되돌릴까요? 지금까지 만든 사건과 단서가 사라집니다.', function () {
            S.api.resetDemo().then(function () {
              S.activeCaseId = null;
              try { localStorage.removeItem(ACTIVE_KEY); } catch (e) {}
              return S.api.signIn('chichi', 'demo1234');
            }).then(function (user) {
              closeAll();
              return enterApp(user);
            }).then(function () {
              setTab('cases');
              toast('데모 데이터를 초기화했습니다');
            }).catch(function (err) {
              toast(err.message || '초기화하지 못했습니다.', 'err');
            });
          });
          break;
        case 'install-app':
          if (S.installPrompt) {
            S.installPrompt.prompt();
            S.installPrompt.userChoice.then(function () { S.installPrompt = null; });
          } else {
            toast('브라우저 메뉴에서 “홈 화면에 추가”를 선택해 주세요.');
          }
          break;
        case 'demo-enter':
          demoEnter();
          break;
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (!$('#lightbox').hidden) {
          $('#lightbox').hidden = true;
          document.body.style.overflow = '';
          return;
        }
        var open = $$('.modal:not([hidden])');
        if (open.length) closeModal(open[open.length - 1]);
        return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute && e.target.getAttribute('role') === 'button') {
        e.preventDefault();
        e.target.click();
      }
    });

    document.addEventListener('submit', function (e) {
      var form = e.target;
      if (form.id === 'authForm') { handleAuthSubmit(e); return; }
      if (form.id === 'formClue' || form.id === 'formCase' || form.id === 'formJoin' || form.id === 'memoForm') return;
      var memoId = form.getAttribute('data-comment-form');
      if (memoId) {
        e.preventDefault();
        var input = form.querySelector('input[name="body"]');
        var body = input ? input.value.trim() : '';
        if (!body) return;
        var c = activeCase();
        if (!c) return;
        if (body.length > 500) body = body.slice(0, 500);
        var btn = form.querySelector('button');
        if (btn) btn.disabled = true;
        S.api.addComment({
          case_id: c.id, memo_id: memoId, body: body,
          created_by: S.user.id, author_name: S.profile.nickname || S.profile.username
        }).then(function (row) {
          var list = S.comments[memoId] || (S.comments[memoId] = []);
          if (!list.some(function (x) { return x.id === row.id; })) list.push(row);
          renderComments(memoId);
          toast('의견을 남겼습니다');
        }).catch(function (err) {
          toast(err.message || '의견을 남기지 못했습니다.', 'err');
          if (btn) btn.disabled = false;
        });
      }
    });

    // 이미지 선택 / 드래그
    var drop = $('#clueDrop');
    var fileInput = $('#clueImage');
    if (drop && fileInput) {
      drop.addEventListener('click', function (e) {
        if (e.target.closest('#clueImageClear')) return;
        fileInput.click();
      });
      fileInput.addEventListener('change', function () {
        if (fileInput.files && fileInput.files[0]) handleImageFile(fileInput.files[0]);
      });
      ['dragenter', 'dragover'].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('is-over'); });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('is-over'); });
      });
      drop.addEventListener('drop', function (e) {
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) handleImageFile(e.dataTransfer.files[0]);
      });
    }
    var clearBtn = $('#clueImageClear');
    if (clearBtn) {
      clearBtn.addEventListener('click', function (e) { e.stopPropagation(); clearPendingImage(); });
    }

    $('#confirmOk').addEventListener('click', function () {
      var fn = S.confirmAction;
      S.confirmAction = null;
      closeModal($('#modalConfirm'));
      if (fn) fn();
    });

    var search = $('#clueSearch');
    if (search) {
      search.addEventListener('input', debounce(function () {
        S.clueQuery = search.value;
        renderClues();
      }, 130));
    }

    $$('.modal').forEach(function (m) {
      m.addEventListener('mousedown', function (e) {
        if (e.target === m && m.id !== 'modalConfirm') closeModal(m);
      });
    });

    $('#lightbox').addEventListener('click', function (e) {
      if (e.target === e.currentTarget) {
        e.currentTarget.hidden = true;
        document.body.style.overflow = '';
      }
    });
    $('#lightboxImg').addEventListener('click', function () {
      this.classList.toggle('is-zoomed');
    });
    $('#zoomBtn').addEventListener('click', function () {
      $('#lightboxImg').classList.toggle('is-zoomed');
    });
  }

  function demoEnter() {
    if (S.mode !== 'demo') return;
    var btn = $('#demoEnterBtn');
    setBusy(btn, true);
    S.api.signIn('chichi', 'demo1234').then(function (user) {
      return enterApp(user);
    }).catch(function () {
      return S.api.signUp('chichi', '치치', 'demo1234').then(function (user) { return enterApp(user); });
    }).catch(function (err) {
      showFormError('authError', err.message || '데모를 시작하지 못했습니다.');
    }).then(function () { setBusy(btn, false); });
  }

  /* ============================================================
     typewriter
     ============================================================ */
  function startTypewriter() {
    var el = $('#typeLine');
    if (!el) return;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var lines = [
      '획득한 단서를 한 곳에 모으세요.',
      '모두의 추론이 실시간으로 쌓입니다.',
      '어디서 열어도 같은 수첩.',
      '사건은 기록되는 순간 선명해집니다.'
    ];
    if (reduce) { el.textContent = lines[0]; return; }
    var li = 0, ci = 0, deleting = false;
    function tick() {
      var line = lines[li];
      if (!deleting) {
        ci++;
        el.textContent = line.slice(0, ci);
        if (ci >= line.length) { deleting = true; setTimeout(tick, 2200); return; }
        setTimeout(tick, 55);
      } else {
        ci--;
        el.textContent = line.slice(0, ci);
        if (ci <= 0) {
          deleting = false;
          li = (li + 1) % lines.length;
          setTimeout(tick, 420);
          return;
        }
        setTimeout(tick, 26);
      }
    }
    setTimeout(tick, 500);
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
