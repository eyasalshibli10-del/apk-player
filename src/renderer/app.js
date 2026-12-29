'use strict';
const $ = (id) => document.getElementById(id);
const api = window.player;
let state = null;
let setupStep = 'intro';

const STATUS = { off: 'متوقف', starting: 'جارٍ التشغيل', on: 'يعمل', stopping: 'جارٍ الإيقاف' };

/** Call the main process, show any error, and return {ok, value}. */
async function call(name, arg) {
  const res = await api[name](arg);
  if (res.error) {
    if (res.error.message) showNotice(res.error.message, res.error);
    return { ok: false };
  }
  return { ok: true, value: res.value };
}

function showNotice(message, error) {
  $('notice-text').textContent = message;
  $('notice').classList.toggle('error', Boolean(error));
  $('notice-fix').hidden = error?.code !== 'ACCEL_FEATURE';
  $('notice').hidden = false;
}
const hideNotice = () => { $('notice').hidden = true; };

const current = () => state.versions.find((v) => v.id === state.settings.version);

function render() {
  const ready = state.installed;
  $('setup').hidden = ready;
  $('home').hidden = !ready;
  $('controls').hidden = !ready;
  const status = $('status');
  status.hidden = !ready;
  status.textContent = `${current().title}: ${STATUS[state.device]}`;
  status.className = `status ${state.device === 'on' ? 'on' : state.device === 'off' ? '' : 'busy'}`;

  if (!ready) {
    renderIntro();
    const step = state.setupRunning ? 'progress' : setupStep;
    for (const s of ['intro', 'license', 'progress']) $(`setup-${s}`).hidden = s !== step;
    return;
  }
  const locked = Boolean(state.busy) || state.device === 'stopping';
  $('drop').disabled = locked;
  $('power').textContent = state.device === 'off' ? 'تشغيل الأندرويد' : 'إيقاف';
  $('power').disabled = state.device === 'stopping' || (state.device === 'off' && locked);
  $('busy').textContent = state.busy ? `${state.busy}…` : state.device === 'starting' ? 'أول تشغيل قد يستغرق عدة دقائق.' : '';
  $('empty').hidden = state.apps.length > 0;
  $('apps').replaceChildren(...state.apps.map((app) => appRow(app, locked)));
}

function renderIntro() {
  const version = current();
  const other = state.versions.find((v) => v.installed);
  const name = version.galaxy ? `${version.title} (${version.note})` : version.title;
  // The emulator itself is another 0.45 GB, needed only the first time.
  const size = (version.downloadGb + (other ? 0 : 0.45)).toFixed(1);
  $('intro-title').textContent = `تجهيز ${name}`;
  $('intro-text').textContent = `يُنزَّل ${version.galaxy ? `${version.note} الأصلي من Google بمقاس شاشة هذا الجوال، وليس نظام سامسونج` : `${name} الرسمي من Google`}. حجم التنزيل ${size} جيجابايت تقريبًا. يحتاج إلى ${version.freeGb} جيجابايت فارغة على القرص، ويحدث هذا مرة واحدة فقط.`;
  $('go-back').hidden = !other;
  if (other) {
    $('go-back').textContent = `الرجوع إلى ${other.title}`;
    $('go-back').onclick = () => { hideNotice(); setupStep = 'intro'; call('saveSettings', { version: other.id }); };
  }
}

function appRow(app, locked) {
  const li = document.createElement('li');
  let icon;
  if (app.icon) {
    icon = new Image();
    icon.src = app.icon;
    icon.alt = '';
  } else {
    icon = document.createElement('span');
    icon.className = 'letter';
    icon.textContent = [...app.label][0].toUpperCase();
    icon.setAttribute('aria-hidden', 'true');
  }
  const name = document.createElement('div');
  name.className = 'app-name';
  const title = document.createElement('b');
  title.dir = 'auto';
  title.textContent = app.label;
  const version = document.createElement('small');
  version.textContent = app.version ? `الإصدار ${app.version}` : app.pkg;
  name.append(title, version);
  li.append(icon, name, action('فتح', 'primary', app, 'launch', locked), action('حذف', 'secondary danger', app, 'uninstall', locked));
  return li;
}

function action(text, className, app, method, locked) {
  const button = document.createElement('button');
  button.textContent = text;
  button.className = className;
  button.disabled = locked;
  button.setAttribute('aria-label', `${text} ${app.label}`);
  button.onclick = () => { hideNotice(); call(method, app.pkg); };
  return button;
}

const mb = (n) => Math.round(n / 1024 ** 2).toLocaleString('ar-SA-u-nu-latn');
function showProgress(p) {
  if (p.phase === 'download') {
    $('progress-title').textContent = `تنزيل ${p.label}`;
    $('progress').value = p.bytes / p.total;
    $('progress-detail').textContent = `${mb(p.bytes)} من ${mb(p.total)} ميجابايت`;
  } else {
    $('progress-title').textContent = `فك ${p.label}`;
    $('progress').value = p.ratio;
    $('progress-detail').textContent = 'قد يستغرق هذا دقائق.';
  }
}

$('show-license').onclick = async () => {
  hideNotice();
  $('show-license').disabled = true;
  const res = await call('license');
  $('show-license').disabled = false;
  if (!res.ok) return;
  $('license-text').textContent = res.value.text;
  setupStep = 'license';
  render();
};
$('accept').onclick = () => { hideNotice(); call('acceptAndInstall'); };
$('cancel-setup').onclick = () => call('cancelSetup');
$('power').onclick = () => { hideNotice(); call(state.device === 'off' ? 'start' : 'stop'); };
$('notice-close').onclick = hideNotice;

async function opened(promise) {
  const res = await promise;
  if (res.ok && res.value) showNotice(`تم فتح «${res.value}»`);
}
$('drop').onclick = () => { hideNotice(); opened(call('pickApk')); };

// Accept a drop anywhere, and never let the window navigate to a dropped file.
addEventListener('dragover', (e) => { e.preventDefault(); $('drop').classList.add('over'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
addEventListener('drop', (e) => {
  e.preventDefault();
  $('drop').classList.remove('over');
  hideNotice();
  for (const file of e.dataTransfer.files) opened(call('openFile', file));
});

const form = $('settings').querySelector('form');
/** Galaxy devices have a fixed screen, so that choice applies only to the others. */
function updateVersionFields() {
  const picked = state.versions.find((v) => v.id === form.elements.version.value);
  $('galaxy-note').hidden = !picked.galaxy;
  $('galaxy-fields').hidden = !picked.galaxy;
  form.elements.screen.disabled = picked.galaxy;
  updateHomeNote();
}
form.elements.version.onchange = updateVersionFields;
/** Only Android 7 and later let the program pick an installed home screen. */
function updateHomeNote() {
  const picked = state.versions.find((v) => v.id === form.elements.version.value);
  $('own-note').hidden = form.elements.home.value !== 'own';
  $('own-note').textContent = picked.canChooseHome
    ? 'يلزم تثبيت ملف APK للواجهة على هذا الجهاز أولًا. إذا لم توجد واجهة مثبتة، يظهر تصميم البرنامج.'
    : 'هذا الخيار يعمل على S6 وS7 وS8 فقط. على هذا الجهاز يظهر تصميم البرنامج.';
}
form.elements.home.onchange = updateHomeNote;

$('open-settings').onclick = () => {
  form.elements.version.replaceChildren(...[['أندرويد حديث', false], ['بمقاس سامسونج جالكسي', true]].map(([label, galaxy]) => {
    const group = document.createElement('optgroup');
    group.label = label;
    group.append(...state.versions.filter((v) => v.galaxy === galaxy).map((v) => new Option(`${v.title} (${v.note})${v.installed ? ' ✓' : ''}`, v.id)));
    return group;
  }));
  form.elements.cores.replaceChildren(...Array.from({ length: Math.min(state.cores, 8) }, (_, i) => new Option(i + 1, i + 1)));
  for (const key of ['version', 'memory', 'cores', 'screen', 'home']) form.elements[key].value = state.settings[key];
  form.elements.city.value = state.settings.city?.name || '';
  updateVersionFields();
  $('accel-result').textContent = '';
  $('settings').returnValue = 'cancel';
  $('settings').showModal();
};
$('settings').onclose = () => {
  if ($('settings').returnValue !== 'save') return;
  hideNotice();
  setupStep = 'intro';
  call('saveSettings', Object.fromEntries(new FormData(form)));
};
$('check-accel').onclick = async () => {
  $('accel-result').textContent = 'جارٍ الفحص…';
  const res = await call('checkAccel');
  if (!res.ok) { $('accel-result').textContent = ''; return; }
  $('accel-result').textContent = res.value.ok ? 'الجهاز جاهز، وتسريع المحاكاة يعمل.' : res.value.message;
  if (!res.value.ok && res.value.reason === 'feature') {
    showNotice(res.value.message, { code: 'ACCEL_FEATURE' });
    $('settings').close('cancel');
  }
};
$('open-log').onclick = async () => {
  const res = await api.openLog();
  if (res.error) $('accel-result').textContent = res.error.message;
};
$('notice-fix').onclick = async () => {
  $('notice-fix').disabled = true;
  const res = await call('enableFeature');
  $('notice-fix').disabled = false;
  if (!res.ok) return;
  if (res.value) showNotice('تم تفعيل الميزة. تلزم الآن إعادة تشغيل الكمبيوتر.');
  else showNotice('لم تُفعَّل الميزة. يلزم قبول طلب صلاحية المسؤول من ويندوز.', { code: 'ACCEL_FEATURE' });
};

api.on('state', (s) => { state = s; render(); });
api.on('progress', showProgress);
api.on('notice', (n) => (n.error ? showNotice(n.error.message, n.error) : showNotice(n.message)));
api.on('closing', () => { $('closing').hidden = false; });
call('state').then((res) => { state = res.value; render(); });
