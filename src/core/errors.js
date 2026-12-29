'use strict';

/** An error whose message is already written for the person using the app. */
class UserError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'UserError';
    this.code = code;
  }
}

const INSTALL_ERRORS = [
  ['INSTALL_FAILED_NO_MATCHING_ABIS', 'هذا التطبيق مبني لمعالجات قديمة (32 بت) لا يدعمها أندرويد {v}. يلزم إصدار 64 بت من التطبيق.'],
  ['INSTALL_FAILED_OLDER_SDK', 'هذا التطبيق يحتاج إصدار أندرويد أحدث من {v}.'],
  ['INSTALL_FAILED_DEPRECATED_SDK_VERSION', 'هذا التطبيق قديم جدًا ولا يقبله أندرويد {v}.'],
  ['INSTALL_FAILED_UPDATE_INCOMPATIBLE', 'توجد نسخة مثبتة من هذا التطبيق بتوقيع مختلف. يلزم حذفها أولًا، وسيحذف ذلك بياناتها.'],
  ['INSTALL_FAILED_VERSION_DOWNGRADE', 'النسخة المثبتة أحدث من هذا الملف. يلزم حذفها أولًا لتثبيت النسخة الأقدم.'],
  ['INSTALL_FAILED_INSUFFICIENT_STORAGE', 'مساحة الأندرويد ممتلئة. حذف بعض التطبيقات يوفّر مساحة.'],
  ['INSTALL_FAILED_MISSING_SPLIT', 'هذا الملف جزء من تطبيق مقسّم ولا يعمل وحده. يلزم ملف APK كامل (Universal).'],
  ['INSTALL_FAILED_MISSING_SHARED_LIBRARY', 'هذا التطبيق يعتمد على مكتبة غير موجودة في الجهاز.'],
  ['INSTALL_PARSE_FAILED_NO_CERTIFICATES', 'ملف APK غير موقّع، وأندرويد يرفض تثبيته.'],
  ['INSTALL_PARSE_FAILED', 'ملف APK تالف أو غير صالح.'],
  ['INSTALL_FAILED_INVALID_APK', 'ملف APK تالف أو غير صالح.'],
];

function installError(output, version) {
  for (const [code, message] of INSTALL_ERRORS) {
    if (!output.includes(code)) continue;
    let text = message.replace('{v}', version);
    if (version === '14' && code === 'INSTALL_FAILED_OLDER_SDK') text += ' يمكن تجربة أندرويد 17 من الإعدادات.';
    if (version === '17' && code === 'INSTALL_FAILED_DEPRECATED_SDK_VERSION') text += ' يمكن تجربة أندرويد 14 من الإعدادات.';
    return new UserError(code, text);
  }
  const code = (output.match(/INSTALL_[A-Z_]+/) || [])[0];
  return new UserError(code || 'INSTALL_FAILED', `تعذّر تثبيت التطبيق.${code ? ` رمز الخطأ: ${code}` : ''}`);
}

module.exports = { UserError, installError };
