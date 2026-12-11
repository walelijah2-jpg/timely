const KEY = 'timely-v1';
const STAGES = [
  { m: 10080, label: '1 week before' },
  { m: 1440, label: '1 day before' },
  { m: 180, label: '3 hours before' },
  { m: 30, label: '30 minutes before' },
  { m: 0, label: 'At the exact time' }
];
const $ = id => document.getElementById(id);
const form = $('form');
let plans = load(), tab = 'upcoming', editing = null, installEvent = null;

function load() {
  try { return clean(JSON.parse(localStorage.getItem(KEY)) || []); } catch { return []; }
}
function clean(data) {
  if (!Array.isArray(data)) return [];
  return data.filter(p => p && typeof p.title === 'string' && Number.isFinite(p.when)).map(p => ({
    id: String(p.id || uid()), title: p.title, type: String(p.type || '📅'), when: p.when,
    venue: String(p.venue || ''), notes: String(p.notes || ''), repeat: String(p.repeat || ''),
    day: p.day || new Date(p.when).getDate(), status: String(p.status || ''), doneAt: p.doneAt || 0,
    stages: Array.isArray(p.stages) ? p.stages : [], sent: Array.isArray(p.sent) ? p.sent : []
  }));
}
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(plans)); }
  catch { toast('Could not save. Phone storage may be full or blocked.'); }
}
function esc(s) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const fmt = t => new Date(t).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function left(t) {
  const m = Math.max(0, Math.ceil((t - Date.now()) / 60000));
  return { d: Math.floor(m / 1440), h: Math.floor(m % 1440 / 60), m: m % 60 };
}
function leftText(t) {
  const { d, h, m } = left(t);
  return d ? `in ${d}d ${h}h` : h ? `in ${h}h ${m}m` : m ? `in ${m}m` : 'now';
}

function render() {
  const now = Date.now();
  const upcoming = plans.filter(p => !p.status && p.when > now).sort((a, b) => a.when - b.when);
  const past = plans.filter(p => p.status || p.when <= now).sort((a, b) => b.when - a.when);
  const done = plans.filter(p => p.status).sort((a, b) => b.doneAt - a.doneAt);
  const attended = done.filter(p => p.status === 'attended').length;
  const miss = done.findIndex(p => p.status === 'missed');

  const hour = new Date().getHours();
  $('greeting').textContent = hour < 12 ? 'Good morning ☀️' : hour < 17 ? 'Good afternoon 👋' : 'Good evening 🌙';
  $('statUpcoming').textContent = upcoming.length;
  $('statStreak').textContent = miss < 0 ? done.length : miss;
  $('statRate').textContent = done.length ? Math.round(attended / done.length * 100) + '%' : '–';

  const next = upcoming[0];
  if (next) {
    const c = left(next.when);
    $('hero').innerHTML = `<p>Next up</p><h2>${esc(next.type)} ${esc(next.title)}</h2>
      <p>${fmt(next.when)}${next.venue ? ' · ' + esc(next.venue) : ''}</p>
      <div class="count"><div><b>${c.d}</b>days</div><div><b>${c.h}</b>hours</div><div><b>${c.m}</b>mins</div></div>`;
  } else {
    $('hero').innerHTML = '<h2>Nothing coming up 🎈</h2><p>Tap + to add your next appointment or hangout.</p>';
  }

  const q = $('search').value.trim().toLowerCase();
  const shown = (tab === 'upcoming' ? upcoming : past).filter(p => (p.title + ' ' + p.venue).toLowerCase().includes(q));
  $('list').innerHTML = shown.map(p => {
    const isPast = p.status || p.when <= now;
    const state = p.status === 'attended' ? '✅ You made it' : p.status === 'missed' ? '❌ Missed' : isPast ? 'Did you make it?' : '⏳ ' + leftText(p.when);
    const maps = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(p.venue);
    return `<li data-id="${esc(p.id)}">
      <h3>${esc(p.type)} ${esc(p.title)}</h3>
      <p>${fmt(p.when)}${p.repeat ? ' · repeats ' + esc(p.repeat) : ''}</p>
      ${p.venue ? `<p>📍 ${esc(p.venue)}</p>` : ''}
      ${p.notes ? `<p>📝 ${esc(p.notes)}</p>` : ''}
      <p><strong>${state}</strong></p>
      <div class="actions">
        ${isPast && !p.status ? '<button data-act="attended">Yes 🎉</button><button data-act="missed">No</button>' : ''}
        ${!isPast ? '<button data-act="calendar">Add to calendar</button><button data-act="share">Invite</button><button data-act="edit">Edit</button>' : ''}
        ${p.venue ? `<a href="${maps}" target="_blank" rel="noopener">Map</a>` : ''}
        <button data-act="delete">Delete</button>
      </div></li>`;
  }).join('') || `<li><p>${q ? 'No matches.' : tab === 'upcoming' ? 'No upcoming plans.' : 'No past plans yet.'}</p></li>`;
  banner();
  if (window.renderPlanner) renderPlanner();
}

function banner() {
  const supported = 'Notification' in window;
  $('banner').hidden = supported && Notification.permission === 'granted';
  $('notifyBtn').hidden = !supported || Notification.permission !== 'default';
  $('bannerText').textContent = !supported
    ? 'To get notifications, install the app first (iPhone: Share, then Add to Home Screen).'
    : Notification.permission === 'denied'
      ? 'Notifications are blocked. Allow them in your browser settings.'
      : 'Turn on notifications so Timely can remind you.';
}

async function notify(title, body, tag) {
  toast(title + ': ' + body);
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const options = { body, tag, icon: 'icon-192.png', vibrate: [200, 100, 200] };
  try {
    const reg = 'serviceWorker' in navigator && await navigator.serviceWorker.getRegistration();
    if (reg) await reg.showNotification(title, options);
    else new Notification(title, options);
  } catch { /* the on-screen message above still shows */ }
}

// Sends reminders that are due. If several were missed while closed, only the latest is sent.
function check() {
  const now = Date.now();
  let changed = false;
  for (const p of plans) {
    if (p.status) continue;
    const due = p.stages.filter(m => !p.sent.includes(m) && now >= p.when - m * 60000);
    if (!due.length) continue;
    p.sent.push(...due);
    changed = true;
    if (now - p.when < 3600000) {
      const when = p.when - now > 60000 ? leftText(p.when) : 'now';
      notify(`${p.type} ${p.title}`, `Starts ${when} · ${fmt(p.when)}${p.venue ? ' · ' + p.venue : ''}${p.notes ? '\n' + p.notes : ''}`, p.id);
    }
  }
  if (changed) save();
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 5000);
}
function confetti() {
  for (let i = 0; i < 40; i++) {
    const s = document.createElement('span');
    s.className = 'confetti';
    s.textContent = ['🎉', '✨', '🎊', '⭐'][i % 4];
    s.style.left = Math.random() * 95 + 'vw';
    s.style.animationDelay = Math.random() * .6 + 's';
    document.body.append(s);
    setTimeout(() => s.remove(), 2600);
  }
}

const localValue = t => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function openForm(p) {
  editing = p || null;
  form.reset();
  $('formTitle').textContent = p ? 'Edit plan' : 'New plan';
  const chosen = p ? p.stages : STAGES.map(s => s.m);
  $('stages').innerHTML = '<legend>Remind me</legend>' + STAGES.map(s =>
    `<label><input type="checkbox" value="${s.m}" ${chosen.includes(s.m) ? 'checked' : ''}>${s.label}</label>`).join('');
  if (p) for (const k of ['title', 'type', 'venue', 'notes', 'repeat']) form.elements[k].value = p[k];
  form.elements.when.value = localValue(p ? p.when : Date.now() + 86400000);
  $('dialog').showModal();
}

form.addEventListener('submit', e => {
  e.preventDefault();
  const f = form.elements;
  const when = new Date(f.when.value).getTime();
  const title = f.title.value.trim();
  if (!title) return toast('Give your plan a name.');
  if (!(when > Date.now())) { $('dialog').close(); openForm(editing); return toast('Pick a time in the future.'); }
  const stages = [...$('stages').querySelectorAll('input:checked')].map(i => Number(i.value));
  const p = {
    id: editing ? editing.id : uid(), title, type: f.type.value, when, venue: f.venue.value.trim(),
    notes: f.notes.value.trim(), repeat: f.repeat.value, day: new Date(when).getDate(), status: '', doneAt: 0,
    stages, sent: stages.filter(m => when - m * 60000 <= Date.now())
  };
  plans = plans.filter(x => x.id !== p.id).concat(p);
  save();
  $('dialog').close();
  render();
  toast('Saved. ' + p.title + ' is ' + leftText(when) + '.');
});

function nextRepeat(p) {
  const d = new Date(p.when);
  do {
    if (p.repeat === 'weekly') d.setDate(d.getDate() + 7);
    else {
      d.setDate(1);
      d.setMonth(d.getMonth() + 1);
      d.setDate(Math.min(p.day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    }
  } while (d.getTime() <= Date.now());
  return { ...p, id: uid(), when: d.getTime(), status: '', doneAt: 0, sent: p.stages.filter(m => d.getTime() - m * 60000 <= Date.now()) };
}

// A calendar file with alarms: the phone's calendar rings even when Timely is closed.
function toCalendar(p) {
  const stamp = t => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const text = s => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const alarms = p.stages.map(m => `BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:${text(p.title)}\r\nTRIGGER:-PT${m}M\r\nEND:VALARM\r\n`).join('');
  const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Timely//EN\r\nBEGIN:VEVENT\r\nUID:${p.id}@timely\r\nDTSTAMP:${stamp(Date.now())}\r\nDTSTART:${stamp(p.when)}\r\nDTEND:${stamp(p.when + 3600000)}\r\nSUMMARY:${text(p.title)}\r\nLOCATION:${text(p.venue)}\r\nDESCRIPTION:${text(p.notes)}\r\n${alarms}END:VEVENT\r\nEND:VCALENDAR\r\n`;
  download('timely-plan.ics', ics, 'text/calendar');
}
function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$('list').addEventListener('click', async e => {
  const act = e.target.dataset.act;
  if (!act) return;
  const p = plans.find(x => x.id === e.target.closest('li').dataset.id);
  if (!p) return;
  if (act === 'edit') return openForm(p);
  if (act === 'calendar') return toCalendar(p);
  if (act === 'share') {
    const text = `${p.type} ${p.title}\n${fmt(p.when)}${p.venue ? '\n📍 ' + p.venue : ''}${p.notes ? '\n' + p.notes : ''}\nSee you there!`;
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast('Invite copied.'); }
    } catch { /* sharing cancelled */ }
    return;
  }
  if (act === 'delete') {
    if (!confirm(`Delete "${p.title}"?`)) return;
    plans = plans.filter(x => x !== p);
  } else {
    p.status = act;
    p.doneAt = Date.now();
    if (p.repeat) { plans.push(nextRepeat(p)); p.repeat = ''; }
    if (act === 'attended') { confetti(); toast('Nice one! Streak growing 🔥'); }
    else toast('No wahala. Next one you go make am 💪');
  }
  save();
  render();
});

document.querySelector('.tabs:not(.views)').addEventListener('click', e => {
  if (!e.target.dataset.tab) return;
  tab = e.target.dataset.tab;
  document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b === e.target));
  render();
});
$('search').addEventListener('input', render);
$('addBtn').addEventListener('click', () => openForm());
$('cancelBtn').addEventListener('click', () => $('dialog').close());
$('notifyBtn').addEventListener('click', async () => {
  await Notification.requestPermission();
  banner();
  if (Notification.permission === 'granted') notify('Timely', 'Reminders are on ✅', 'welcome');
});
$('exportBtn').addEventListener('click', () => download('timely-backup.json', JSON.stringify({ plans, days }), 'application/json'));
$('importFile').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text());
    const data = clean(Array.isArray(raw) ? raw : raw.plans);
    const restored = restoreDays(raw.days);
    if (!data.length && !restored) throw new Error();
    const ids = new Set(data.map(p => p.id));
    plans = plans.filter(p => !ids.has(p.id)).concat(data);
    save();
    render();
    toast(`Restored ${data.length} plans.`);
  } catch { toast('That is not a Timely backup file.'); }
  e.target.value = '';
});

addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; $('installBtn').hidden = false; });
$('installBtn').addEventListener('click', async () => { installEvent.prompt(); $('installBtn').hidden = true; });

function tick() { check(); render(); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
setInterval(tick, 20000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
tick();
