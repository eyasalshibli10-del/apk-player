'use strict';
const { execFile } = require('node:child_process');

const run = (file, args, opts = {}) => new Promise((resolve) => {
  execFile(file, args, { windowsHide: true, timeout: 30000, ...opts }, (err, stdout, stderr) => {
    resolve({ ok: !err, output: `${stdout}${stderr}` });
  });
});
const powershell = (script) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 600000 });

/** Returns {ok:true} or {ok:false, reason:'bios'|'feature'|'unknown', message}. */
async function checkAccel({ emulator, env, platform }) {
  const res = await run(emulator, ['-accel-check'], { env });
  if (res.ok) return { ok: true };
  if (platform !== 'win32') return { ok: false, reason: 'unknown', message: 'تسريع المحاكاة (KVM) غير متاح على هذا الجهاز.' };
  const probe = await powershell('$c=Get-CimInstance Win32_Processor|Select-Object -First 1;$s=Get-CimInstance Win32_ComputerSystem;"$($c.VirtualizationFirmwareEnabled) $($s.HypervisorPresent)"');
  return explain(probe.output);
}

function explain(probe) {
  // Windows reports firmware support as False once a hypervisor is running, so both must be off.
  if (/^\s*False\s+False/i.test(probe)) {
    return { ok: false, reason: 'bios', message: 'المحاكاة الافتراضية مقفلة في إعدادات BIOS. يلزم إعادة تشغيل الكمبيوتر والدخول إلى BIOS (غالبًا بزر F2 أو Del) ثم تفعيل خيار Intel VT-x أو SVM Mode.' };
  }
  return { ok: false, reason: 'feature', message: 'ميزة Windows Hypervisor Platform غير مفعّلة. يمكن تفعيلها من هنا، ثم تلزم إعادة تشغيل الكمبيوتر.' };
}

/** Ask Windows (with its own admin prompt) to turn on the hypervisor feature. */
async function enableFeature() {
  const res = await powershell("$p=Start-Process dism.exe -ArgumentList '/online','/enable-feature','/featurename:HypervisorPlatform','/all','/norestart' -Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $(if ($p.ExitCode -in 0,3010) {0} else {1})");
  return res.ok;
}

module.exports = { checkAccel, enableFeature, explain };
