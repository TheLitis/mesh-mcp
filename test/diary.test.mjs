import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeDiary } from '../extension/diary.js';

function summary(kind, accessibility, controls = [], options = {}) {
  return summarizeDiary({ snapshotId: 'snapshot', views: [{ accessibility }], controls },
    { kind, ...options }, '2026-01-02');
}

test('homework binds repeated cards without shifting IDs and separates unknown status from debt', () => {
  const text = [
    'Среда, 31 декабря', 'История', '08:30 - 09:15', 'Без ссылки',
    'Физика', '09:25 - 10:10', 'Решить', '1', 'Решить',
    'Четверг, 1 января', 'Физика', '09:25 – 10:10', 'Решить',
    'Пятница, 2 января', 'География', '12:00 – 12:45', 'Карта', 'О проекте', 'Школа',
  ].join('\n');
  const controls = [[1, 'Решить 1'], [1, 'Решить'], [2, 'Решить'], [3, 'Карта']]
    .flatMap(([key, label], i) => [{ kind: 'checkbox', selected: key === 2 },
      { id: i + 10, label, url: 'https://school.mos.ru/diary/homeworks/homeworks/' + key + '_normal' }]);
  const all = summary('homework', text, controls);
  assert.deepEqual(all.items.map(x => x.id), [undefined, 10, 12, 13]);
  assert.equal(all.items[0].date, '2025-12-31');
  assert.equal(all.items[2].date, '2026-01-01');
  assert.equal(all.items[3].task, 'Карта');
  const debts = summary('debts', text, controls);
  assert.equal(debts.unknownCompletion, 1);
  assert.deepEqual(debts.items.map(x => x.id), [10]);
  assert.deepEqual(summary('homework', text, controls, { subject: 'физ', from: '2026-01-01' })
    .items.map(x => x.id), [12]);
  assert.throws(() => summary('homework', text, [], { from: '2026-01-02', to: '2025-12-30' }));
});

test('grade averages come from the diary and preserve the displayed period', () => {
  const v = summary('grades', 'По предмету\nХимия\nI полугодие\n4,67\nсредний балл\n4\n5\nО проекте');
  assert.deepEqual(v.items, [{ subject: 'Химия', period: 'I полугодие', average: 4.67, marks: [4, 5] }]);
  assert.ok(summary('grades', 'По дате\nЗдесь пока нет данных').emptyOrUnrecognized);
});

test('schedule preserves weekly dates across New Year and never guesses a selected day', () => {
  const week = summary('schedule', 'Январь\n29 Дек - 4 Янв\nПн29\n08:30 – 09:15\nк42\nИстория\nВт30\nСр31\nЧт1\n09:25 – 10:10\nк2\nХимия');
  assert.deepEqual(week.items.map(x => x.date), ['2025-12-29', '2026-01-01']);
  const day = summary('schedule', '1 урок 08:30 – 09:15 каб. № 36\nРусский язык\nДомашнее задание\nТекст\nПеремена 10 минут\n09:15 - 09:25');
  assert.equal(day.items.length, 1);
  assert.equal(day.items[0].homework, 'Текст');
  assert.equal(day.missingDates, true);
});

test('history parses separate attempts and distinguishes pending evaluation from an unknown score', () => {
  const history = summary('history', 'Попытка №1\n4,5 из 5 баллов\nПопытка № 2\nНа проверке\nПопытка №3');
  assert.deepEqual(history.items.map(x => x.status), ['graded', 'pending_manual_review', 'unknown']);
  assert.equal(history.items[0].earned, 4.5);
  assert.equal(summary('history', 'Тест завершён\n4 / 5 баллов').items[0].maximum, 5);
  assert.equal(summary('history', 'Приступить к прохождению: попытка №1').items.length, 0);
});
