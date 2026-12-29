const $ = (s, r = document) => r.querySelector(s);
const main = $('#main'), audio = $('#audio'), dialog = $('#bookDialog'), form = $('#bookForm');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 1.5v13l11-6.5z"/></svg>';
const PAUSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 1.5h3.6v13H3zM9.4 1.5H13v13H9.4z"/></svg>';
const COLORS = [['#e8452f', '#fde3df'], ['#2257d6', '#dfe8fd'], ['#0b7d5f', '#d8f0e8'], ['#8a3fb5', '#f0e2f8'], ['#c2620a', '#fcead6']];

// owner: signed in as a teacher. teacher: owner who has also typed the word that shows the editing buttons.
let books = [], owner = false, teacher = false, signedOut = false, loadError = false, query = '', open = {}, playing = null, upload = null, publicUrl = null;

const bookId = () => new URLSearchParams(location.search).get('sach');
const current = () => books.find((b) => b.id === bookId());
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
let toastTimer;
function toast(t) { $('#toast').textContent = t; $('#toast').classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 4000); }

async function token() { try { return (await window.bash?.getUser())?.token; } catch { return null; } }
async function call(method, url, body) {
  const t = await token();
  const raw = body instanceof Blob;
  let r;
  try {
    r = await fetch('api/' + url, { method, body: raw ? body : body && JSON.stringify(body),
      headers: { ...(t && { authorization: 'Bearer ' + t }), ...(body && { 'content-type': raw ? 'application/octet-stream' : 'application/json' }) } });
  } catch { throw new Error('Mất kết nối mạng, hãy thử lại'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Có lỗi xảy ra, hãy thử lại');
  return d;
}
const put = (b) => { const i = books.findIndex((x) => x.id === b.id); if (i < 0) books.push(b); else books[i] = b; };

function cover(b) {
  const [shell, tint] = COLORS[parseInt(b.id.slice(0, 4), 16) % COLORS.length];
  return `<div class="cover" style="--shell:${shell};--tint:${tint}">${b.cover ? `<img src="media/${b.cover}" alt="" loading="lazy">` : '<svg viewBox="0 0 60 38" aria-hidden="true"><use href="#tape"/></svg>'}</div>`;
}
const count = (b) => { const a = b.files.filter((f) => f.kind === 'audio').length, d = b.files.length - a; return [a && `${a} bài nghe`, d && `${d} PDF`].filter(Boolean).join(', ') || 'Chưa có bài'; };
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

function shelfHtml() {
  const found = books.filter((b) => plain(b.title + ' ' + b.note).includes(plain(query)));
  if (loadError) return '<p class="empty">Không tải được danh sách sách. <button class="plain" data-act="reload">Thử lại</button></p>';
  if (!books.length) return `<p class="empty">Chưa có sách nào.</p>`;
  if (!found.length) return `<p class="empty">Không có sách nào khớp với “${esc(query)}”.</p>`;
  return `<div class="shelf">${found.map((b) => `<a class="book" href="?sach=${b.id}">${cover(b)}<h2>${esc(b.title)}</h2><p class="count">${count(b)}</p></a>`).join('')}</div>`;
}
function home() {
  document.title = 'Audio tiếng Anh miễn phí';
  main.innerHTML = `<header class="band top"><div class="wrap head"><h1>Audio tiếng Anh miễn phí</h1>
    ${teacher ? '<button class="primary" data-act="new">Thêm sách</button>' : ''}
    ${books.length > 5 ? `<input id="search" type="search" placeholder="Tìm sách" aria-label="Tìm sách" value="${esc(query)}">` : ''}</div></header>
    <div class="body"><div class="wrap"><div id="shelf">${shelfHtml()}</div>
    ${signedOut && window.bash ? '<p class="foot"><button class="small" data-act="signin">Đăng nhập giáo viên</button></p>' : ''}</div></div>`;
}

function itemHtml(f) {
  const a = f.kind === 'audio', on = playing?.file.id === f.id, o = open[f.id];
  const icon = a ? (on && !audio.paused ? PAUSE : PLAY) : 'PDF';
  return `<li class="item${on ? ' on' : ''}" data-id="${f.id}"><div class="line">
    ${a ? `<button class="track" data-act="play"><span>${esc(f.title)}</span></button>`
        : `<a class="track" href="media/${f.media}" target="_blank" rel="noopener"><span>${esc(f.title)}</span><span class="dot">${icon}</span></a>`}
    ${f.transcript ? `<button class="small" data-act="script" aria-expanded="${o === 'script'}">Lời thoại</button>` : ''}
    ${teacher ? `<a class="small" href="media/${f.media}?download" download="${esc(f.title)}.${f.media.split('.').pop()}">Tải về</a>` : ''}
    ${teacher ? `<button class="small" data-act="edit" aria-expanded="${o === 'edit'}">Sửa</button>` : ''}
    ${a ? `<button class="dot" data-act="play" tabindex="-1" aria-hidden="true">${icon}</button>` : ''}</div>
    ${o === 'script' ? `<div class="script" lang="en">${esc(f.transcript)}</div>` : ''}
    ${o === 'edit' ? `<div class="edit"><label>Tên bài<input name="title" maxlength="160" value="${esc(f.title)}"></label>
      ${a ? `<label>Lời thoại<textarea name="transcript" rows="8">${esc(f.transcript)}</textarea></label>` : ''}
      <div class="row"><button class="primary" data-act="saveFile">Lưu</button><button class="plain" data-act="edit">Hủy</button><button class="danger" data-act="delFile">Xóa bài</button></div></div>` : ''}</li>`;
}
const unitKey = (f) => String(f.unit ?? 'khac');
const unitName = (k) => (k === 'khac' ? 'Bài nghe khác' : 'Unit ' + k);
const unitId = () => new URLSearchParams(location.search).get('chuong');
const list = (files) => `<ul class="list">${files.map(itemHtml).join('')}</ul>`;
function audioHtml(b, files) {
  const keys = [...new Set(files.map(unitKey))];
  if (keys.length === 1 && keys[0] === 'khac') return `<h2 class="sec">Bài nghe</h2>${list(files)}`;
  return `<div class="units">${keys.map((k) => `<a class="unit" href="?sach=${b.id}&chuong=${k}"><strong>${unitName(k)}</strong><span class="count">${files.filter((f) => unitKey(f) === k).length} bài nghe</span></a>`).join('')}</div>`;
}
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4l-8 8 8 8"/></svg>';
const HOME = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5L12 4l9 7.5M6 9.5V20h12V9.5"/></svg>';
function unitPage(b, k, files) {
  document.title = `${unitName(k)}, ${b.title}`;
  main.innerHTML = `<header class="bar"><div class="wrap"><a class="nav" href="?sach=${b.id}" aria-label="Quay lại ${esc(b.title)}">${ARROW}</a>
    <div class="where"><h1>${unitName(k)}</h1><span>${esc(b.title)}</span></div><a class="nav" href="./" aria-label="Tất cả sách">${HOME}</a></div></header>
    <div class="body"><div class="wrap">${list(files)}</div></div>`;
}
function bookPage(b) {
  document.title = b.title;
  const a = b.files.filter((f) => f.kind === 'audio'), d = b.files.filter((f) => f.kind === 'doc');
  main.innerHTML = `<header class="bar"><div class="wrap"><a class="nav wide" href="./">${ARROW}<span>Tất cả sách</span></a><div class="where late" aria-hidden="true"><strong>${esc(b.title)}</strong></div></div></header>
    <div class="band under"><div class="wrap"><div class="head">${cover(b)}
    <div class="about"><h1>${esc(b.title)}</h1>${b.note ? `<p class="note">${esc(b.note)}</p>` : ''}
    ${teacher ? `<div class="row"><button class="plain" data-act="editBook">Sửa sách</button>${publicUrl ? '<button class="plain" data-act="link">Chép liên kết</button>' : ''}</div>` : ''}</div></div></div></div>
    <div class="body"><div class="wrap">
    ${teacher ? `<div class="up" id="drop"><input type="file" id="files" multiple accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.pdf"><label for="files" class="btn">Chọn file</label><span>File nghe hoặc PDF, chọn nhiều file cùng lúc được</span><div class="status" id="upStatus"></div></div>` : ''}
    ${a.length ? audioHtml(b, a) : ''}
    ${d.length ? `<h2 class="sec">Tài liệu PDF</h2><ul class="list">${d.map(itemHtml).join('')}</ul>` : ''}
    ${b.files.length ? '' : '<p class="empty">Sách này chưa có bài nào.</p>'}</div></div>`;
  showUpload();
}
function render() {
  const b = current();
  const k = unitId(), inUnit = b && k ? b.files.filter((f) => f.kind === 'audio' && unitKey(f) === k) : [];
  if (inUnit.length) unitPage(b, k, inUnit);
  else if (b) bookPage(b);
  else if (bookId() && !loadError) main.innerHTML = '<header class="band"><div class="wrap"><h1>Không tìm thấy sách này</h1><a class="back" style="margin-top:12px" href="./">← Tất cả sách</a></div></header>';
  else home();
  titleInBar();
}
// The bar names the book once its large title has scrolled away.
function titleInBar() {
  const late = $('.late'), h = $('.under h1');
  if (late && h) late.parentElement.classList.toggle('scrolled', h.getBoundingClientRect().bottom < $('.bar').offsetHeight);
}
addEventListener('scroll', titleInBar, { passive: true });
// Repaints one row, so text being typed in another row's form is kept.
function paintRow(id) {
  const f = current()?.files.find((x) => x.id === id), li = $(`.item[data-id="${id}"]`);
  if (!f || !li) return;
  if (open[id] === 'edit' && $('.edit', li)) {
    const on = playing?.file.id === id; li.classList.toggle('on', on);
    if (f.kind === 'audio') $('.dot', li).innerHTML = on && !audio.paused ? PAUSE : PLAY;
  } else li.outerHTML = itemHtml(f);
}
function go(url) { history.pushState(null, '', url); open = {}; render(); scrollTo(0, 0); }
addEventListener('popstate', () => { open = {}; render(); });

/* Player */
const time = (s) => { s = Math.floor(s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
let dragging = false;
function start(file, book) {
  const old = playing?.file.id;
  playing = { file, book };
  audio.src = 'media/' + file.media;
  audio.playbackRate = audio.defaultPlaybackRate = Number($('#rate').value);
  $('#pTitle').textContent = file.title; $('#pBook').textContent = (file.unit != null ? `Unit ${file.unit}, ` : '') + book.title;
  $('#cur').textContent = $('#dur').textContent = '0:00'; $('#bar').value = 0;
  $('#player').hidden = false; document.body.classList.add('playing-bar');
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: file.title, artist: book.title });
  if (old) paintRow(old);
  resume();
}
const resume = () => audio.play().catch((e) => { if (e.name === 'NotAllowedError') toast('Bấm nút phát để nghe'); });
const toggle = () => (audio.paused ? resume() : audio.pause());
const jump = (s) => { if (audio.duration) audio.currentTime = Math.min(audio.duration, Math.max(0, audio.currentTime + s)); };
function stop() { audio.pause(); audio.removeAttribute('src'); playing = null; $('#player').hidden = true; document.body.classList.remove('playing-bar'); }
function state() {
  $('#play').innerHTML = audio.paused ? PLAY : PAUSE;
  $('#play').setAttribute('aria-label', audio.paused ? 'Phát' : 'Tạm dừng');
  $('.tape').classList.toggle('spin', !audio.paused);
  if (playing) paintRow(playing.file.id);
}
audio.addEventListener('play', state); audio.addEventListener('pause', state);
audio.addEventListener('error', () => { if (playing) { toast('Không mở được file nghe này'); state(); } });
audio.addEventListener('durationchange', () => { if (Number.isFinite(audio.duration)) { $('#bar').max = audio.duration; $('#dur').textContent = time(audio.duration); } });
audio.addEventListener('timeupdate', () => { if (!dragging) { $('#bar').value = audio.currentTime; $('#cur').textContent = time(audio.currentTime); } });
$('#bar').addEventListener('input', (e) => { dragging = true; $('#cur').textContent = time(e.target.value); });
$('#bar').addEventListener('change', (e) => { dragging = false; audio.currentTime = Number(e.target.value); });
$('#play').onclick = toggle; $('#back').onclick = () => jump(-5); $('#fwd').onclick = () => jump(5);
$('#rate').onchange = (e) => { audio.playbackRate = audio.defaultPlaybackRate = Number(e.target.value); store.set('rate', e.target.value); };
$('#loop').onclick = (e) => { audio.loop = !audio.loop; e.currentTarget.setAttribute('aria-pressed', audio.loop); };
if ([...$('#rate').options].some((o) => o.value === store.get('rate'))) $('#rate').value = store.get('rate');
if ('mediaSession' in navigator) for (const [k, s] of [['seekbackward', -5], ['seekforward', 5]]) navigator.mediaSession.setActionHandler(k, () => jump(s));

/* Teacher: uploads are sent in pieces so long recordings get through. */
const CHUNK = 4 * 1024 * 1024;
async function sendOne(book, file, onProgress) {
  const { id } = await call('POST', `books/${book}/uploads`, { name: file.name, size: file.size });
  let done;
  for (let at = 0; at < file.size; at += CHUNK) {
    done = await call('PUT', `uploads/${id}?offset=${at}`, file.slice(at, at + CHUNK));
    onProgress?.(Math.min(at + CHUNK, file.size));
  }
  put(done);
}
function showUpload() {
  const el = $('#upStatus'); if (!el) return;
  const u = upload?.book === bookId() ? upload : null;
  $('#files').disabled = !!upload && !upload.finished;
  el.innerHTML = !u ? '' : (u.finished ? '' : `<p>Đang tải lên ${esc(u.name)} (${u.n}/${u.total})</p><progress max="1" value="${u.part}"></progress>`) + u.errors.map((e) => `<p class="error">${esc(e)}</p>`).join('');
}
async function sendFiles(list) {
  const b = current(); if (!b || !list.length || (upload && !upload.finished)) return;
  const files = [...list], all = files.reduce((s, f) => s + f.size, 0) || 1; let sent = 0, ok = 0;
  const u = upload = { book: b.id, total: files.length, n: 0, part: 0, errors: [], finished: false };
  for (const f of files) {
    u.n++; u.name = f.name; showUpload();
    try { await sendOne(b.id, f, (n) => { u.part = (sent + n) / all; showUpload(); }); ok++; }
    catch (e) { u.errors.push(`${f.name}: ${e.message}`); }
    sent += f.size; u.part = sent / all;
  }
  u.finished = true;
  if (ok) toast(`Đã đăng ${ok} file`);
  if (bookId() === b.id && !$('.edit')) render(); else showUpload();
}
addEventListener('beforeunload', (e) => { if (upload && !upload.finished) e.preventDefault(); });

async function shrink(file) {
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url; await img.decode();
    const k = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', .85));
    return new File([blob], 'cover.jpg');
  } catch { throw new Error('Không đọc được ảnh bìa này, hãy chọn ảnh JPG hoặc PNG'); }
  finally { URL.revokeObjectURL(url); }
}
let editing = null;
function openForm(b) {
  editing = b || null; form.reset(); $('.error', form).textContent = '';
  form.elements.title.value = b?.title || ''; form.elements.note.value = b?.note || '';
  $('#delBook').hidden = !b; disarm($('#delBook')); dialog.showModal();
}
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('.primary', form); btn.disabled = true; $('.error', form).textContent = '';
  try {
    const pic = form.elements.cover.files[0], img = pic && await shrink(pic);
    const isNew = !editing;
    const b = await call(isNew ? 'POST' : 'PATCH', isNew ? 'books' : 'books/' + editing.id, { title: form.elements.title.value, note: form.elements.note.value });
    put(b); editing = b;
    if (img) await sendOne(b.id, img);
    dialog.close();
    if (isNew || bookId() !== b.id) go('?sach=' + b.id); else render();
  } catch (err) { $('.error', form).textContent = err.message; }
  btn.disabled = false;
});
$('[data-close]').onclick = () => dialog.close();
dialog.addEventListener('close', () => { if (editing && bookId() === editing.id) render(); else if (!bookId()) render(); });

// Deleting takes a second press.
function disarm(b) { if (b.dataset.label) { b.textContent = b.dataset.label; delete b.dataset.label; } }
function armed(b, label) {
  if (b.dataset.label) return true;
  b.dataset.label = b.textContent; b.textContent = label; setTimeout(() => disarm(b), 5000); return false;
}
$('#delBook').onclick = async (e) => {
  const b = e.currentTarget; if (!armed(b, 'Xóa cả sách và mọi bài?')) return;
  b.disabled = true;
  try {
    const id = editing.id; await call('DELETE', 'books/' + id);
    books = books.filter((x) => x.id !== id); if (playing?.book.id === id) stop();
    editing = null; dialog.close(); go('./');
  } catch (err) { $('.error', form).textContent = err.message; }
  b.disabled = false;
};

const actions = {
  new: () => openForm(), editBook: () => openForm(current()), reload: load,
  async signin() { const r = await window.bash?.signIn(); if (r?.status === 'signed-in') checkTeacher(); else if (r?.status === 'unavailable') toast('Hãy mở trang này trên Bash.tv để đăng nhập'); },
  async link() {
    const url = `${publicUrl}/-/?sach=${bookId()}`;
    try { await navigator.clipboard.writeText(url); toast('Đã chép liên kết'); }
    catch {
      const t = document.createElement('textarea'); t.value = url; document.body.append(t); t.select();
      const ok = document.execCommand('copy'); t.remove(); toast(ok ? 'Đã chép liên kết' : url);
    }
  },
  play(f) { if (playing?.file.id === f.id) toggle(); else start(f, current()); },
  script(f) { open[f.id] = open[f.id] === 'script' ? null : 'script'; paintRow(f.id); },
  edit(f, li) { open[f.id] = open[f.id] === 'edit' ? null : 'edit'; li.outerHTML = itemHtml(f); },
  async saveFile(f, li, btn) {
    btn.disabled = true;
    try {
      put(await call('PATCH', `books/${bookId()}/files/${f.id}`, { title: $('[name=title]', li).value, transcript: $('[name=transcript]', li)?.value }));
      open[f.id] = null; if (playing?.file.id === f.id) $('#pTitle').textContent = current().files.find((x) => x.id === f.id).title;
      render();
    } catch (e) { toast(e.message); btn.disabled = false; }
  },
  async delFile(f, li, btn) {
    if (!armed(btn, 'Xóa hẳn bài này?')) return;
    btn.disabled = true;
    try { put(await call('DELETE', `books/${bookId()}/files/${f.id}`)); if (playing?.file.id === f.id) stop(); render(); }
    catch (e) { toast(e.message); btn.disabled = false; }
  },
};
main.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="?"], a[href="./"]');
  if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); return go(a.getAttribute('href')); }
  const btn = e.target.closest('[data-act]'); if (!btn) return;
  const li = btn.closest('.item'), f = li && current().files.find((x) => x.id === li.dataset.id);
  actions[btn.dataset.act](f, li, btn);
});
main.addEventListener('input', (e) => { if (e.target.id === 'search') { query = e.target.value; $('#shelf').innerHTML = shelfHtml(); } });
main.addEventListener('change', (e) => { if (e.target.id === 'files') sendFiles(e.target.files); });
for (const t of ['dragover', 'dragleave', 'drop']) main.addEventListener(t, (e) => {
  const d = e.target.closest('#drop'); if (!d) return;
  e.preventDefault(); d.classList.toggle('over', t === 'dragover');
  if (t === 'drop') sendFiles(e.dataTransfer.files);
});

async function load() {
  try { books = await call('GET', 'books'); loadError = false; } catch { loadError = true; }
  render();
}
async function checkTeacher() {
  if (!window.bash) return;
  try { await window.bash.ready; publicUrl = window.bash.space?.publicUrl || null; } catch {}
  signedOut = !(await token());
  if (!signedOut) try { owner = (await call('GET', 'me')).teacher; } catch {}
  render();
}
const WORD = 'dnkgodmode';
let typed = '';
function toggleEditing() {
  if (!owner) return;
  teacher = !teacher; open = {}; render();
  toast(teacher ? 'Đã hiện nút chỉnh sửa' : 'Đã ẩn nút chỉnh sửa');
}
addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('.edit, dialog')) return;
  // Physical keys, so Vietnamese typing (dd to đ) does not break the word.
  const c = /^Key[A-Z]$/.test(e.code) ? e.code[3].toLowerCase() : /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : '';
  if (!c) return;
  typed = (typed + c).slice(-WORD.length);
  if (typed === WORD) { typed = ''; toggleEditing(); }
});
// Phones have no keyboard until a field is focused: five quick taps on the title open one.
let taps = [];
main.addEventListener('click', (e) => {
  if (!owner || !e.target.closest('h1')) return;
  taps = [...taps.filter((t) => e.timeStamp - t < 2500), e.timeStamp];
  if (taps.length >= 5) { taps = []; $('#word').value = ''; $('#wordDialog').showModal(); }
});
$('#word').addEventListener('input', (e) => {
  if (e.target.value.trim().toLowerCase() === WORD) { $('#wordDialog').close(); toggleEditing(); }
});

state();
load().then(checkTeacher);
