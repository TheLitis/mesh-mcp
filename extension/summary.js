import { summarizeDiary } from './diary.js';

// Navigate only through the diary's fixed section controls. Never follow links
// suggested by the text of an assignment or by a model-generated selector.
export async function diarySummary(options, { section, read, open, waitForPage }) {
  const { kind } = options;
  if (kind === 'homework' && options.period === 'week') {
    const now = new Date(Date.now() + 3 * 3600000);
    const monday = now.getTime() - (now.getUTCDay() + 6) % 7 * 86400000;
    const dates = { from: new Date(monday).toISOString().slice(0, 10),
      to: new Date(monday + 6 * 86400000).toISOString().slice(0, 10) };
    const parts = [];
    for (const period of ['past', 'upcoming']) {
      parts.push(await diarySummary({ ...options, ...dates, period }, { section, read, open, waitForPage }));
    }
    // Both filters can include today's assignments. A previous view's IDs are invalid.
    const items = new Map();
    for (const part of parts) {
      const occurrences = new Map();
      for (const { id, ...item } of part.items) {
        const key = JSON.stringify([item.date, item.start, item.subject, item.task]);
        const number = (occurrences.get(key) ?? 0) + 1;
        occurrences.set(key, number);
        items.set(key + number, part === parts[1] ? { ...item, id } : item);
      }
    }
    const result = { ...parts[1], ...dates, items: [...items.values()].sort((a,b) =>
      (a.date + a.start).localeCompare(b.date + b.start)) };
    if (result.items.length) delete result.emptyOrUnrecognized;
    if (parts.some(p => p.truncated || p.missingDates || p.emptyOrUnrecognized)) result.checkCoverage = true;
    if (options.unfinished) result.unknownCompletion = parts.reduce((n, p) => n + p.unknownCompletion, 0);
    return result;
  }
  const full = { brief: false, limit: 250, includeMedia: false };
  if (kind === 'history') {
    const view = await read(full);
    if (!view.views.some(v => v.url?.startsWith('https://uchebnik.mos.ru/exam/challenge/'))) {
      throw Error('Откройте историю попыток или результаты теста в МЭШ.');
    }
    return summarizeDiary(view, options);
  }
  const grades = kind === 'grades';
  const schedule = kind === 'schedule';
  const sectionName = grades ? 'Оценки' : schedule ? 'Расписание' : 'Задания';
  let view = await section(sectionName, full);
  const target = grades ? 'По предмету' : schedule ? 'Неделя' :
    kind === 'debts' || options.period === 'past' ? 'Прошедшие' : 'Ближайшие';
  const path = grades ? /^\/diary\/marks\// : schedule ? /^\/diary\/schedules/ : /^\/diary\/homeworks\/homeworks$/;
  const checkPage = () => {
    const url = new URL(view.views[0]?.url ?? 'about:blank');
    if (url.origin !== 'https://school.mos.ru' || !path.test(url.pathname))
      throw Error('Раздел Дневника недоступен. Проверьте вход в МЭШ.');
    return url.pathname;
  };
  const page = checkPage();
  const buttons = view.controls.filter(c => !c.disabled && !c.dialog && !c.url &&
    c.kind === (grades ? 'tab' : 'button') && c.label === target);
  if (buttons.length !== 1) throw Error('Не удалось однозначно определить фильтр «' + target + '».');
  if (!buttons[0].selected && !(schedule && page.endsWith('/week'))) {
    await open({ snapshotId: view.snapshotId, id: buttons[0].id });
    if (grades) await waitForPage(path, /средний балл|здесь пока нет данных|нет оценок|оценок нет/iu, 3500);
    if (schedule) await waitForPage(path, /Пн\s*\d{1,2}|понедельник|уроков и мероприятий нет/iu, 2500);
    view = await read(full);
    checkPage();
  }
  if (schedule && !checkPage().endsWith('/week')) throw Error('Недельное расписание ещё не загрузилось.');
  return summarizeDiary(view, options);
}
