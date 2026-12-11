const DAYS_KEY = 'timely-days-v1', SESSION_KEY = 'timely-session';
const DAY_START = 7 * 60, DAY_END = 22 * 60, APPT_MINS = 60;
let days = readJson(DAYS_KEY, {}), session = readJson(SESSION_KEY, null), view = 'home', claiming = false;

function readJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
}
function saveDays() {
  try { localStorage.setItem(DAYS_KEY, JSON.stringify(days)); } catch { toast('Could not save your planner.'); }
}
function keyOf(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function addDays(key, n) {
  const d = new Date(key + 'T12:00');
  d.setDate(d.getDate() + n);
  return keyOf(d);
}
const toMins = s => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const toTime = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const tasksOf = key => days[key]?.tasks || [];
const apptsOf = key => plans.filter(p => keyOf(p.when) === key);
function dayOf(key) { return days[key] || (days[key] = { tasks: [], awarded: false, claimed: '' }); }

function restoreDays(data) {
  if (!data || typeof data !== 'object') return false;
  let count = 0;
  for (const [key, d] of Object.entries(data)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !Array.isArray(d?.tasks)) continue;
    days[key] = {
      awarded: !!d.awarded, claimed: String(d.claimed || ''),
      tasks: d.tasks.filter(t => t && typeof t.title === 'string').map(t => ({
        id: String(t.id || uid()), title: t.title, start: /^\d\d:\d\d$/.test(t.start) ? t.start : '',
        mins: Number(t.mins) || 30, done: !!t.done
      }))
    };
    count++;
  }
  saveDays();
  return count > 0;
}

// Appointments are fixed blocks. They are only read here, never changed.
function busyBlocks(key) {
  return apptsOf(key).map(p => {
    const d = new Date(p.when), from = d.getHours() * 60 + d.getMinutes();
    return [from, from + APPT_MINS];
  });
}
const isFree = (busy, from, mins) => busy.every(([a, b]) => from + mins <= a || from >= b);
function findSlot(busy, mins, from, earliest) {
  for (const begin of [Math.max(from, earliest), earliest]) {
    for (let t = Math.ceil(begin / 15) * 15; t + mins <= DAY_END; t += 15) {
      if (isFree(busy, t, mins)) return t;
    }
  }
  return null;
}
function earliestNow() {
  const d = new Date();
  return Math.max(DAY_START, Math.ceil((d.getHours() * 60 + d.getMinutes()) / 15) * 15);
}

function structureDay() {
  const key = keyOf(Date.now()), earliest = earliestNow(), busy = busyBlocks(key);
  const open = tasksOf(key).filter(t => !t.done);
  if (!open.length) return toast('Add a task first, then I will fit it around your appointments.');
  for (const t of tasksOf(key)) if (t.done && t.start) busy.push([toMins(t.start), toMins(t.start) + t.mins]);
  const move = [];
  // Keep times that already work, then fit the rest into the gaps.
  for (const t of [...open].sort((a, b) => (a.start || '99').localeCompare(b.start || '99'))) {
    if (t.start && toMins(t.start) >= earliest && isFree(busy, toMins(t.start), t.mins)) busy.push([toMins(t.start), toMins(t.start) + t.mins]);
    else move.push(t);
  }
  let unplaced = 0;
  for (const t of move) {
    const slot = findSlot(busy, t.mins, t.start ? toMins(t.start) : earliest, earliest);
    if (slot === null) { t.start = ''; unplaced++; continue; }
    t.start = toTime(slot);
    busy.push([slot, slot + t.mins]);
  }
  saveDays();
  renderPlanner();
  toast(unplaced ? `Day structured. ${unplaced} task(s) did not fit before 10pm.` : 'Day structured. Your appointments stayed where they were.');
}

// Suggestions unlock after planning on 3 days in a row.
function unlocked() {
  const today = keyOf(Date.now());
  return Object.keys(days).some(k => addDays(k, 2) < today && [0, 1, 2].every(n => tasksOf(addDays(k, n)).length));
}
function suggest() {
  const today = keyOf(Date.now());
  const have = new Set(tasksOf(today).map(t => t.title.toLowerCase()));
  const seen = new Map();
  for (let n = 14; n >= 1; n--) {
    const counted = new Set();
    for (const t of tasksOf(addDays(today, -n))) {
      const name = t.title.toLowerCase();
      if (counted.has(name)) continue;
      counted.add(name);
      const s = seen.get(name) || { count: 0, start: '' };
      seen.set(name, { title: t.title, mins: t.mins, start: t.start || s.start, count: s.count + 1 });
    }
  }
  return [...seen].filter(([name, s]) => s.count >= 2 && !have.has(name)).map(([, s]) => s)
    .sort((a, b) => b.count - a.count).slice(0, 5);
}

function dayStatus(key) {
  const tasks = tasksOf(key), appts = apptsOf(key);
  const total = tasks.length + appts.length;
  const done = tasks.filter(t => t.done).length + appts.filter(p => p.status === 'attended').length;
  return { total, done, complete: total > 0 && done === total };
}
// 10 points once per day. Yesterday is included for late-night appointments.
function award() {
  const today = keyOf(Date.now());
  for (const key of [addDays(today, -1), today]) {
    if (days[key]?.awarded || !dayStatus(key).complete) continue;
    dayOf(key).awarded = true;
    saveDays();
    confetti();
    toast('Whole day complete. +10 points! 🏆');
  }
  claimPoints();
}

const RECAP_KEY = 'timely-recap-v1';
let recapShown = false;
const weekStart = key => addDays(key, -((new Date(key + 'T12:00').getDay() + 6) % 7));
const awardedIn = start => [0, 1, 2, 3, 4, 5, 6].filter(n => days[addDays(start, n)]?.awarded).length;
const totalPoints = () => Object.values(days).filter(d => d.awarded).length * 10;

// First open of a new week: show last week's points and the running total.
function checkRecap() {
  if (recapShown) return;
  const thisWeek = weekStart(keyOf(Date.now()));
  let last = null;
  try { last = localStorage.getItem(RECAP_KEY); } catch { /* handled below */ }
  if (last === thisWeek) return;
  recapShown = true;
  try { localStorage.setItem(RECAP_KEY, thisWeek); } catch { /* shown once per visit */ }
  const ended = addDays(thisWeek, -7);
  const hadData = [0, 1, 2, 3, 4, 5, 6].some(n => days[addDays(ended, n)] || apptsOf(addDays(ended, n)).length);
  if (!hadData) return;
  const n = awardedIn(ended), end = addDays(ended, 6);
  const short = k => new Date(k + 'T12:00').toLocaleDateString([], { day: 'numeric', month: 'short' });
  $('recapTitle').textContent = n === 7 ? 'Perfect week! 🏆' : n >= 4 ? 'Strong week 💪' : n ? 'Good start 🌱' : 'New week, fresh start ✨';
  $('recapRange').textContent = `${short(ended)} to ${short(end)}`;
  $('recapPoints').textContent = n * 10;
  $('recapDays').textContent = `${n}/7`;
  $('recapTotal').textContent = totalPoints();
  $('recapMsg').textContent = n === 7 ? 'You completed every single day. That is real consistency.'
    : n ? `You completed ${n} day${n > 1 ? 's' : ''} last week. Your points keep adding up, week after week.`
    : 'No completed days last week. This week is a clean slate, and every complete day earns 10 points.';
  if (!$('dialog').open) $('recap').showModal();
}
$('recapClose').addEventListener('click', () => $('recap').close());

function renderPlanner() {
  award();
  checkRecap();
  const today = keyOf(Date.now()), { total, done } = dayStatus(today);
  const monday = addDays(today, -((new Date().getDay() + 6) % 7));
  $('dayProgress').textContent = `${done}/${total}`;
  $('weekPoints').textContent = Object.keys(days).filter(k => k >= monday && days[k].awarded).length * 10;
  $('allPoints').textContent = totalPoints();
  const weeks = [...new Set(Object.keys(days).filter(k => days[k].awarded).map(weekStart))].sort().reverse().slice(0, 12);
  $('weeks').innerHTML = weeks.map(s => `<details><summary>Week of ${new Date(s + 'T12:00').toDateString().slice(4)} · ${awardedIn(s) * 10} pts</summary><p>${awardedIn(s)} of 7 days completed</p></details>`).join('')
    || '<p class="note">Complete a whole day to start earning.</p>';
  $('dayNote').textContent = days[today]?.awarded ? 'You earned 10 points today. 🎉' : 'Finish everything on today\'s list to earn 10 points.';

  const picks = unlocked() ? suggest() : [];
  $('suggestions').innerHTML = !unlocked()
    ? '<p class="note">🔒 Plan 3 days in a row to unlock suggestions.</p>'
    : picks.length ? '<p class="note">💡 Suggested from your past plans</p><div class="actions">' +
      picks.map((s, i) => `<button class="ghost" data-pick="${i}">+ ${esc(s.title)}</button>`).join('') + '</div><br>' : '';

  const rows = [
    ...tasksOf(today).map(t => ({
      at: t.start || '99', html: `<li class="item" data-id="${esc(t.id)}"><input type="checkbox" data-task ${t.done ? 'checked' : ''} aria-label="Done">
        <div><h3>${esc(t.title)}</h3><p>${t.start ? esc(t.start) : 'Any time'} · ${Number(t.mins)} min</p></div><button data-remove aria-label="Remove">✕</button></li>`
    })),
    ...apptsOf(today).map(p => {
      const at = toTime(new Date(p.when).getHours() * 60 + new Date(p.when).getMinutes());
      const state = p.status === 'attended' ? '✅ Done' : p.status === 'missed' ? '❌ Missed' : '';
      return {
        at, html: `<li class="item locked" data-id="${esc(p.id)}"><div><h3>🔒 ${esc(p.type)} ${esc(p.title)}</h3><p>${at}${p.venue ? ' · ' + esc(p.venue) : ''} ${state}</p></div>
        ${!p.status && p.when <= Date.now() ? '<button data-attend>I made it</button>' : ''}</li>`
      };
    })
  ].sort((a, b) => a.at.localeCompare(b.at));
  $('agenda').innerHTML = rows.map(r => r.html).join('') || '<li><p>Your day is empty. Fresh start!</p></li>';

  const past = [...new Set([...Object.keys(days), ...plans.map(p => keyOf(p.when))])]
    .filter(k => k < today && dayStatus(k).total).sort().reverse().slice(0, 60);
  const open = [...document.querySelectorAll('#history details[open]')].map(d => d.dataset.day);
  $('history').innerHTML = past.map(k => {
    const s = dayStatus(k);
    const items = [
      ...apptsOf(k).map(p => `${p.status === 'attended' ? '✅' : '⬜'} 🔒 ${esc(p.title)}`),
      ...tasksOf(k).map(t => `${t.done ? '✅' : '⬜'} ${esc(t.title)}`)
    ];
    return `<details data-day="${k}" ${open.includes(k) ? 'open' : ''}><summary>${new Date(k + 'T12:00').toDateString()} · ${s.done}/${s.total}${days[k]?.awarded ? ' · 🏆 +10' : ''}</summary><p>${items.join('<br>')}</p></details>`;
  }).join('') || '<p class="note">Past days will show here.</p>';
}

// ---------- Account and leaderboard (Supabase) ----------
const configured = () => SUPABASE_URL && SUPABASE_KEY;
function setSession(data) {
  session = data && { token: data.access_token, refresh: data.refresh_token, id: data.user.id, expires: Date.now() + data.expires_in * 1000 };
  try { session ? localStorage.setItem(SESSION_KEY, JSON.stringify(session)) : localStorage.removeItem(SESSION_KEY); } catch { /* stays in memory */ }
}
async function api(path, body, token) {
  const res = await fetch(SUPABASE_URL + path, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.msg || data?.message || data?.error_description || 'Request failed'), { status: res.status });
  return data;
}
async function token() {
  if (Date.now() > session.expires - 60000) {
    try { setSession(await api('/auth/v1/token?grant_type=refresh_token', { refresh_token: session.refresh })); }
    catch (e) { if (e.status === 400 || e.status === 401) setSession(null); throw e; }
  }
  return session.token;
}
async function claimPoints() {
  if (claiming || !configured() || !session) return;
  claiming = true;
  try {
    const today = keyOf(Date.now());
    for (const key of [addDays(today, -1), today]) {
      const d = days[key];
      if (!d?.awarded || d.claimed === session.id) continue;
      await api('/rest/v1/rpc/claim_daily_points', { p_day: key }, await token());
      d.claimed = session.id;
      saveDays();
    }
  } catch { /* tried again on the next refresh */ }
  claiming = false;
}

async function showBoard() {
  const box = $('account'), list = $('board');
  list.innerHTML = '';
  if (!configured()) { box.innerHTML = '<p class="card">The leaderboard is not connected yet. Follow SETUP.md to connect it.</p>'; return; }
  if (!session) {
    box.innerHTML = `<form id="authForm" class="card"><p>Sign in to join the leaderboard. Your display name is visible to other users.</p>
      <input name="name" maxlength="24" placeholder="Display name (new accounts)" aria-label="Display name">
      <input name="email" type="email" required placeholder="Email" aria-label="Email">
      <input name="password" type="password" required minlength="6" placeholder="Password" aria-label="Password">
      <div class="row"><button value="signup" class="ghost">Create account</button><button value="signin">Sign in</button></div></form>`;
    return;
  }
  box.innerHTML = '<button id="signOut" class="link">Sign out</button>';
  list.innerHTML = '<li><p>Loading…</p></li>';
  try {
    await claimPoints();
    const rows = await api('/rest/v1/rpc/leaderboard', {}, await token());
    list.innerHTML = rows.map(r => `<li class="item ${r.me ? 'me' : ''}"><b>${Number(r.rank)}</b><div>${esc(r.name)}${r.me ? ' (you)' : ''}</div><b>${Number(r.points)} pts</b></li>`).join('')
      || '<li><p>No points yet this week. Be the first!</p></li>';
  } catch (e) {
    if (!session) return showBoard();
    list.innerHTML = `<li><p>Could not load the leaderboard: ${esc(e.message)}</p></li>`;
  }
}

$('account').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target.elements, signup = e.submitter?.value === 'signup';
  const email = f.email.value.trim(), password = f.password.value, name = f.name.value.trim();
  if (signup && !name) return toast('Enter a display name.');
  try {
    const data = signup
      ? await api('/auth/v1/signup', { email, password, data: { name } })
      : await api('/auth/v1/token?grant_type=password', { email, password });
    if (!data.access_token) return toast('Check your email to confirm, then sign in.');
    setSession(data);
    showBoard();
  } catch (err) { toast(err.message); }
});
$('account').addEventListener('click', e => { if (e.target.id === 'signOut') { setSession(null); showBoard(); } });

document.querySelector('.views').addEventListener('click', e => {
  if (!e.target.dataset.view) return;
  view = e.target.dataset.view;
  for (const v of ['home', 'planner', 'board']) $('view-' + v).hidden = v !== view;
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b === e.target));
  $('addBtn').hidden = view === 'board';
  if (view === 'board') showBoard();
});
$('taskForm').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target.elements, title = f.title.value.trim();
  if (!title) return;
  const key = keyOf(Date.now()), start = f.start.value, mins = Number(f.mins.value);
  dayOf(key).tasks.push({ id: uid(), title, start, mins, done: false });
  saveDays();
  e.target.reset();
  renderPlanner();
  if (start && !isFree(busyBlocks(key), toMins(start), mins)) toast('That clashes with an appointment. Tap "Structure my day" to move it.');
});
$('suggestions').addEventListener('click', e => {
  const s = suggest()[e.target.dataset.pick];
  if (!s) return;
  const key = keyOf(Date.now()), busy = busyBlocks(key);
  for (const t of tasksOf(key)) if (t.start) busy.push([toMins(t.start), toMins(t.start) + t.mins]);
  const slot = s.start ? findSlot(busy, s.mins, toMins(s.start), earliestNow()) : null;
  dayOf(key).tasks.push({ id: uid(), title: s.title, start: slot === null ? '' : toTime(slot), mins: s.mins, done: false });
  saveDays();
  renderPlanner();
});
$('structureBtn').addEventListener('click', structureDay);
$('agenda').addEventListener('click', e => {
  const id = e.target.closest('li')?.dataset.id;
  if (e.target.hasAttribute('data-attend')) {
    const p = plans.find(x => x.id === id);
    p.status = 'attended';
    p.doneAt = Date.now();
    if (p.repeat) { plans.push(nextRepeat(p)); p.repeat = ''; }
    save();
    return render();
  }
  const tasks = tasksOf(keyOf(Date.now())), i = tasks.findIndex(t => t.id === id);
  if (i < 0) return;
  if (e.target.hasAttribute('data-task')) tasks[i].done = e.target.checked;
  else if (e.target.hasAttribute('data-remove')) tasks.splice(i, 1);
  else return;
  saveDays();
  renderPlanner();
});
renderPlanner();
