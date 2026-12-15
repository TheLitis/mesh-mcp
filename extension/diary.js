import { describeGrading } from './assessment.js';

const months = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const dateHeading = /^(?:(?:понедельник|вторник|среда|четверг|пятница|суббота|воскресенье),? )?(\d{1,2}) ([а-яё]+)(?: (\d{4}))?$/iu;
const clock = /^(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})$/u;
const number = s => Number(s.replace(',', '.'));
const normalize = s => s.replace(/\s+/gu, ' ').trim();

function monthNumber(word) {
  const prefix = word.toLowerCase().slice(0, 3);
  return prefix === 'мая' ? 5 : months.indexOf(prefix) + 1;
}

// School pages omit the year. Use the closest calendar occurrence, including
// the December/January boundary. Dates are compared as Moscow calendar days.
function dateOf(day, month, year, today) {
  if (!month) return;
  const y = Number(today.slice(0, 4));
  const options = (year ? [+year] : [y, y - 1, y + 1])
    .map(candidate => new Date(Date.UTC(candidate, month - 1, +day)))
    .filter(d => d.getUTCMonth() === month - 1 && d.getUTCDate() === +day);
  const distance = d => Math.abs(d - Date.parse(today));
  return options.sort((a, b) => distance(a) - distance(b))[0]?.toISOString().slice(0, 10);
}

function homework(lines, controls, today) {
  const links = controls.flatMap((c, i) => {
    if (!/^https:\/\/school\.mos\.ru\/diary\/homeworks\/homeworks\/\d+_normal$/u.test(c.url)) return [];
    const box = controls[i - 1];
    return [{ ...c, markedDone: box?.kind === 'checkbox' ? Boolean(box.selected) : undefined }];
  });
  const items = [];
  let date;
  for (let i = 0; i < lines.length; i++) {
    const heading = lines[i].match(dateHeading);
    if (heading && monthNumber(heading[2])) {
      date = dateOf(heading[1], monthNumber(heading[2]), heading[3], today);
      continue;
    }
    const time = lines[i].match(clock);
    if (!date || !time || !lines[i - 1]) continue;
    const subject = lines[i - 1];
    let end = i + 1;
    while (end < lines.length && !clock.test(lines[end + 1]) &&
      !monthNumber(lines[end].match(dateHeading)?.[2] ?? '')) end++;
    const text = lines.slice(i + 1, end).join(' ');
    // Bind only exact visible labels. Do not shift IDs onto the next lesson
    // when an assignment has no clickable link or pages are truncated.
    let rest = text;
    const seen = new Set();
    while (rest) {
      const match = links.findIndex(c => c.label && (rest === c.label || rest.startsWith(c.label + ' ')));
      if (match < 0) break;
      const [link] = links.splice(match, 1);
      rest = rest.slice(link.label.length).trim();
      if (seen.has(link.url)) continue;
      seen.add(link.url);
      items.push({ date, subject, start: time[1], task: link.label, id: link.id, markedDone: link.markedDone });
    }
    if (rest) items.push({ date, subject, start: time[1], task: rest });
    i = end - 1;
  }
  return items;
}

function schedule(lines, today) {
  const items = [];
  const month = monthNumber(lines.find(l => /^[а-яё]+$/iu.test(l) && monthNumber(l)) ?? '');
  let date;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = line.match(dateHeading);
    if (heading && monthNumber(heading[2])) date = dateOf(heading[1], monthNumber(heading[2]), heading[3], today);
    const day = line.match(/^(?:Пн|Вт|Ср|Чт|Пт|Сб|Вс)\s*(\d{1,2})$/iu);
    if (day && month) {
      // The week calendar lists every possible week as a button.
      const range = lines.find(s => new RegExp('^' + day[1] + ' [А-Яа-яЁё]+ [-–] ').test(s) &&
        s.split(' ').some(w => monthNumber(w) === month));
      if (date && !line.startsWith('Пн')) {
        const next = new Date(Date.parse(date) + 86400000);
        date = next.getUTCDate() === +day[1] ? next.toISOString().slice(0, 10) : undefined;
      } else {
        date = dateOf(day[1], range ? monthNumber(range.split(' ')[1]) : month, undefined, today);
      }
    }
    const lesson = line.match(/^(\d+) урок (\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})(?: каб\. № (.+))?$/iu);
    if (lesson && lines[i + 1]) {
      items.push({ date, lesson: +lesson[1], start: lesson[2], end: lesson[3], room: lesson[4], subject: lines[i + 1],
        ...(lines[i + 2] === 'Домашнее задание' && { homework: lines[i + 3] }) });
    } else if (!day && date && clock.test(line) && lines[i + 1] && !/^Перемена/iu.test(lines[i - 1])) {
      const [, start, end] = line.match(clock);
      const room = lines[i + 1].match(/^к(\d.*|Спортивный зал)$/u)?.[1];
      const category = /^(?:Дополнительное образование|Внеурочная деятельность)$/u.test(lines[i + 2]);
      items.push({ date, start, end, room, subject: lines[i + (room || category ? 2 : 1)] });
    }
  }
  return items;
}

function grades(lines) {
  const items = [];
  for (let i = 3; i < lines.length; i++) {
    if (!/^средний балл$/iu.test(lines[i])) continue;
    const marks = [];
    for (let j = i + 1; /^[1-5]$/u.test(lines[j]); j++) marks.push(+lines[j]);
    const average = number(lines[i - 1]);
    items.push({ subject: lines[i - 3], period: lines[i - 2], average: Number.isFinite(average) ? average : null, marks });
  }
  return items;
}

function history(lines, result) {
  const starts = lines.flatMap((line, i) => /^попытка\s*№?\s*\d+/iu.test(line) ? [i] : []);
  if (!starts.length) return result ? [result] : [];
  return starts.map((i, index) => {
    const rows = lines.slice(i, starts[index + 1]);
    const score = rows.join(' ').match(/(\d+(?:[,.]\d+)?)\s*(?:\/|из)\s*(\d+(?:[,.]\d+)?)\s+балл/iu);
    return { attempt: +lines[i].match(/\d+/u)[0],
      ...(score ? { status: 'graded', earned: number(score[1]), maximum: number(score[2]) } :
        describeGrading(rows) ?? { status: 'unknown' }) };
  });
}

export function summarizeDiary(view, { kind, from, to, subject, unfinished = false } = {},
  today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10)) {
  if (from && to && from > to) throw new Error('Дата начала позже даты окончания.');
  const source = kind === 'history' ? view.views?.map(v => v.accessibility).join('\n') : view.views?.[0]?.accessibility;
  const lines = (source ?? '').split('\n').map(normalize).filter(Boolean);
  const footer = lines.indexOf('О проекте');
  if (footer >= 0) lines.length = footer;
  let items;
  switch (kind) {
    case 'debts':
    case 'homework': items = homework(lines, view.controls ?? [], today); break;
    case 'grades': items = grades(lines); break;
    case 'schedule': items = schedule(lines, today); break;
    case 'history': items = history(lines, view.result ?? describeGrading(lines)); break;
    default: throw new Error('Неизвестный вид сводки.');
  }
  const dated = ['schedule', 'homework', 'debts'].includes(kind);
  const filtered = items.filter(item =>
    (!subject || item.subject?.toLowerCase().includes(subject.trim().toLowerCase())) &&
    (!dated || ((!from || item.date >= from) && (!to || item.date <= to))) &&
    (kind !== 'debts' || item.date < today) &&
    (!(kind === 'debts' || unfinished) || item.markedDone === false));
  return { kind, scope: 'visible', snapshotId: view.snapshotId, items: filtered,
    ...(dated && items.some(item => !item.date) && { missingDates: true }),
    ...((kind === 'debts' || unfinished) && { completionSource: 'diaryCheckbox',
      unknownCompletion: items.filter(item => item.markedDone === undefined).length }),
    ...(view.views?.[0]?.truncated && { truncated: true }),
    ...(!items.length && { emptyOrUnrecognized: true }) };
}
