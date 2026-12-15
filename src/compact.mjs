import { createHash } from 'node:crypto';

// A caller can reference the entire last set. Never omit only part of a set:
// contentIndexes in the page metadata must continue to refer to the same order.
export function imageRevision(payloads, requested) {
  if (!requested || !payloads.length || payloads.some(p => p.mimeType !== 'image/png')) return {};
  const hash = createHash('sha256');
  for (const { base64 } of payloads) hash.update(base64).update('\n');
  const imagesRevision = hash.digest('hex').slice(0, 24);
  return imagesRevision === requested ? { imagesRevision, reuseImages: true } : { imagesRevision };
}

// Keep the original IDs even when hiding repetitive navigation. A full snapshot
// remains available through mesh_read({brief:false}).
export function compactView(view, options = {}) {
  if (!view.views || options.brief === false) return view;
  const filtered = options.query || options.start;
  const page = view.views[0];
  const diary = page?.url?.startsWith('https://school.mos.ru/diary/');
  if (diary) {
    const text = page.accessibility ?? '';
    const card = text.lastIndexOf('\nДомашнее задание\n');
    const inCard = /\/homeworks\/homeworks\/[^/]+/.test(page.url) && card >= 0;
    const heading = text.search(/^(?:ЗАДАНИЯ|\d{1,2}\s*[-–]\s*\d{1,2}\s+[а-яё]+)\s*$/mu);
    if (inCard || heading >= 0) {
      const start = inCard ? card : heading;
      page.accessibility = text.slice(start).split(/^О\s+проекте\s*$/imu)[0]
        .replace(/(?:^(?:Пн|Вт|Ср|Чт|Пт|Сб|Вс)\s+\d{1,2}\s+){7,}/gmu, '')
        .replace(/\n{2,}/g, '\n').trim();
      const lastFooter = view.controls.findLast(c => c.label === 'Написать нам')?.id;
      const footer = view.controls.find(c => c.label === 'О проекте')?.id;
      const head = view.controls.find(c => c.label === 'Школа')?.id;
      view.controls = view.controls.filter(c => {
        if (/УЧАЩИЙСЯ|УЧЕНИК/u.test(c.label) && c.label.includes('События')) return false;
        if (filtered) return true;
        if (inCard && lastFooter) return c.id > lastFooter;
        if (c.dialog) return true;
        if (head && c.id <= head) return ['Задания', 'Расписание'].includes(c.label);
        return !(footer && lastFooter && c.id >= footer && c.id <= lastFooter) &&
          !(c.kind === 'checkbox' && !c.label && !c.selected);
      });
    }
  }
  if (view.assessment || page?.url?.includes('/exam/challenge/')) {
    const dialog = view.controls.some(c => c.dialog);
    for (const v of view.views) {
      if (!v.accessibility) continue;
      const lines = v.accessibility.split('\n').map(l => l.trim()).filter(Boolean);
      const confirm = lines.findIndex(l => /^Вы уверены, что хотите/iu.test(l));
      const student = lines.indexOf('УЧЕНИК', 0);
      const header = student < 8 && lines[0] === 'Библиотека' ? student + 1 : 0;
      const from = dialog && confirm >= 0 ? confirm : header;
      v.accessibility = lines.slice(from).filter(l => !/^(?:Ваш ответ отправлен|НазадДалее|\d+\s*\/\s*\d+ отвечено)$/iu.test(l)).join('\n');
    }
    if (!filtered && !options.includeImages && view.result?.status === 'graded' && Number.isFinite(view.result.earned)) {
      delete view.assessment;
      for (const v of view.views) delete v.accessibility;
      view.controls = view.controls.filter(c => !c.dialog && /истори|перепройти|ответы/iu.test(c.label));
    }
  }
  if (view.assessment && !filtered && !options.includeImages) {
    const labels = view.controls.filter(c => ['radio', 'checkbox'].includes(c.kind)).map(c => c.label);
    for (const v of view.views) {
      if (!v.accessibility || !labels.length) continue;
      const lines = v.accessibility.split('\n');
      const end = lines.lastIndexOf('Ответить');
      if (end >= labels.length + 3 && labels.every((label, i) => label && lines[end - labels.length + i] === label)) {
        lines.splice(end - labels.length, labels.length);
        v.accessibility = lines.join('\n');
      }
    }
  }
  // Delta reads never cache action IDs. The new snapshot must be used even
  // when the visible content has not changed.
  if (options.since && !options.includeMedia && !options.includeImages) {
    const { snapshotId, ...state } = view;
    const revision = createHash('sha256').update(JSON.stringify(state)).digest('hex').slice(0, 24);
    if (revision === options.since) return { snapshotId, revision, unchanged: true };
    return { ...view, revision };
  }
  return view;
}
