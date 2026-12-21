'use strict';
(() => {

const labels = ['Opening','Page I','Page II','Page III','Page IV','Page V','Closing scene'];
const timeFormat = {hour:'numeric', minute:'2-digit', second:'2-digit'};
const shortTime = new Intl.DateTimeFormat(undefined,timeFormat);
const fullTime = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',...timeFormat});
function stamp(value,format=fullTime) {
  const ms = value ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? format.format(ms) : 'Not recorded';
}
const duration = ms => ms < 1000 ? '<1s' : Math.floor(ms/60000)+'m '+Math.floor(ms/1000)%60+'s';
function add(parent,tag,text='',cls='') {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  parent.append(el);
  return el;
}
function cell(parent,cls,top,bottom) {
  const group = add(parent,'span','',cls);
  add(group,'strong',top);
  add(group,'small',bottom);
}
function detail(dl,label,value) {
  const pair = add(dl,'div');
  add(pair,'dt',label);
  add(pair,'dd',value);
}
function renderVisit(list,x,expanded) {
  const route = x.route || '';
  const pages = [...route].filter(i=>labels[i]);
  const hasPage = pages.length > 0;
  const finished = pages.includes('6');
  const durations = Array.isArray(x.durations) ? x.durations : [];
  const elapsed = durations.reduce((sum,ms)=>sum+(Number(ms)||0),0);
  const accepted = Boolean(x.unlocked_at);
  const language = x.language === 'en' ? 'English' : x.language === 'vi' ? 'Tiếng Việt' : null;
  const languageFallback = accepted && !x.language ? 'Not selected' : 'Not recorded';
  let location = 'No page recorded';
  if (hasPage) {
    const state = x.state === 'left' ? 'Page closed or left' : x.state === 'hidden' ? 'Tab hidden' :
      Date.now()-Date.parse(x.seen) > 45000 ? 'Inactive' : 'Visible';
    location = state+' · '+labels[pages.at(-1)];
  }
  const row = add(list,'details');
  row.dataset.when = x.opened;
  row.open = expanded.has(x.opened);
  const head = add(row,'summary');
  cell(head,'arrival',stamp(x.opened),location);
  cell(head,accepted?'access accepted':'access',accepted?'Password accepted':'Password',stamp(x.unlocked_at,shortTime));
  cell(head,'language',language || 'Language',language ? stamp(x.selected_at,shortTime) : languageFallback);
  cell(head,finished?'outcome complete':'outcome',finished?'Reached end':hasPage?'No end seen':'Not started',
    hasPage && durations.length ? duration(elapsed)+' visible' : '—');
  const body = add(row,'article');
  const timeline = add(body,'dl');
  detail(timeline,'Visit started',stamp(x.opened));
  detail(timeline,'Password accepted',stamp(x.unlocked_at));
  detail(timeline,language ? 'Language selected · '+language : 'Language',language ? stamp(x.selected_at) : languageFallback);
  detail(timeline,'Last update',stamp(x.seen));
  if (!hasPage) {
    add(body,'p','No reading pages recorded.');
    return;
  }
  add(body,'p',pages.map(i=>labels[i]).join(' → '));
  const table = add(body,'table');
  add(table,'caption','Visible time by page');
  const tbody = add(table,'tbody');
  labels.forEach((name,i)=>{
    if (!pages.includes(String(i))) return;
    const tr = add(tbody,'tr');
    add(tr,'th',name).scope = 'row';
    add(tr,'td',durations[i] == null ? 'Not recorded' : duration(durations[i]));
  });
}

const signin = document.getElementById('signin');
const report = document.getElementById('report');
const input = document.getElementById('key');
const submit = signin.querySelector('button');
const feedback = document.getElementById('feedback');
const status = document.getElementById('status');
const refresh = document.getElementById('refresh');
const idleLimit = 10 * 60 * 1000;
let lastActivity = 0;
let key = '';
let pending = null;
let timer;

function lock(message = '') {
  clearTimeout(timer);
  pending?.abort();
  pending = null;
  key = '';
  input.value = '';
  report.hidden = true;
  document.getElementById('list').replaceChildren();
  report.querySelectorAll('#totals b').forEach(el => el.textContent = '—');
  status.textContent = '';
  feedback.textContent = message;
  signin.hidden = false;
  submit.disabled = refresh.disabled = false;
  submit.textContent = 'Open dashboard';
}

function active() {
  if (!key) return;
  lastActivity = Date.now();
  clearTimeout(timer);
  timer = setTimeout(expire, idleLimit);
}
function expire() {
  if (key && Date.now() - lastActivity >= idleLimit) lock('Locked after 10 minutes of inactivity.');
}

async function load(candidate) {
  if (pending || !candidate) return;
  const request = new AbortController();
  pending = request;
  const timeout = setTimeout(() => request.abort(), 15000);
  submit.disabled = refresh.disabled = true;
  submit.textContent = 'Opening…';
  feedback.textContent = '';
  try {
    const r = await fetch('https://dfojomocbbpidebwdbde.supabase.co/rest/v1/rpc/story_activity', {
      method:'POST', credentials:'omit', cache:'no-store', redirect:'error',
      referrerPolicy:'no-referrer', signal:request.signal,
      headers:{ apikey:'sb_publishable_tqmUSuNrEx3i5sGEU_qQYQ_7JTumjjT', 'Content-Type':'application/json' },
      body: JSON.stringify({owner_key:candidate})
    });
    if (pending !== request) return;
    if (r.status === 429) {
      lock('Too many attempts. Please try again in 15 minutes.');
      return;
    }
    if (r.status === 401 || r.status === 403) {
      lock('Dashboard PIN not accepted. Check the PIN and try again.');
      input.focus();
      return;
    }
    if (!r.ok) throw Error();
    const rows = await r.json();
    if (pending !== request) return;
    const starts = rows.filter(x=>x.route?.includes('1')).length;
    const ends = rows.filter(x=>x.route?.includes('6')).length;
    const totals = {visits:rows.length,starts,ends,rate:starts?Math.round(100*ends/starts)+'%':'—'};
    const list = document.querySelector('#list');
    const opened = new Set([...list.querySelectorAll('details[open]')].map(e=>e.dataset.when));
    const next = document.createDocumentFragment();
    if (!rows.length) add(next,'p','No visits recorded yet.');
    for (const x of rows) renderVisit(next,x,opened);
    for (const [id,value] of Object.entries(totals)) document.getElementById(id).textContent = value;
    list.replaceChildren(next);
    status.className = '';
    status.textContent = 'Updated at '+shortTime.format(new Date());
    if (!key) {
      key = candidate;
      active();
      signin.hidden = true;
      input.value = '';
      report.hidden = false;
      window.scrollTo(0,0);
    }
  } catch {
    if (pending !== request) return;
    if (!key) feedback.textContent = 'Couldn’t open the dashboard. Check your connection and try again.';
    else {
      status.className = 'error';
      status.textContent = 'Refresh failed. Showing the last available activity.';
    }
  } finally {
    clearTimeout(timeout);
    if (pending === request) {
      pending = null;
      submit.disabled = refresh.disabled = false;
      submit.textContent = 'Open dashboard';
    }
  }
}
signin.querySelector('form').addEventListener('submit', event => {
  event.preventDefault();
  load(input.value.trim());
});
submit.disabled = false;
document.getElementById('lock').addEventListener('click', () => lock());
refresh.addEventListener('click', () => load(key));
for (const name of ['pointerdown','keydown','scroll']) {
  window.addEventListener(name, active, {passive:true});
}
window.addEventListener('pagehide', () => lock());
function update() {
  expire();
  if (!document.hidden && key) load(key);
}
document.addEventListener('visibilitychange', update);
setInterval(update, 15000);
})();
