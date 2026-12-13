import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compactView } from '../src/compact.mjs';

const question = () => ({
  snapshotId: 'old', assessment: { number: 2 },
  views: [{ accessibility: 'ЗАДАНИЕ 2\nВыберите\nЗначение?\nДа\nНет\nОтветить' }],
  controls: [{ kind: 'radio', id: 5, label: 'Да' }, { kind: 'radio', id: 7, label: 'Нет' }],
});

test('краткий ответ сохраняет варианты и новые ID при чтении изменений', () => {
  const first = compactView(question(), { since: 'new' });
  assert.equal(first.views[0].accessibility, 'ЗАДАНИЕ 2\nВыберите\nЗначение?\nОтветить');
  assert.deepEqual(first.controls, question().controls);
  assert.deepEqual(compactView({ ...question(), snapshotId: 'fresh' }, { since: first.revision }),
    { unchanged: true, snapshotId: 'fresh', revision: first.revision });
  const changed = question();
  changed.controls[1].selected = true;
  assert.notEqual(compactView(changed, { since: first.revision }).revision, first.revision);
  assert.deepEqual(compactView(question(), { brief: false }), question());
});

test('календарь не заслоняет уроки, карточка сохраняет ссылку и кнопку', () => {
  const page = { url: 'https://school.mos.ru/diary/schedules/day',
    accessibility: 'Профиль\n07 - 13 декабря\n' + 'Пн\n7\n'.repeat(35) + 'Физика\nО проекте\nФутер' };
  const brief = compactView({ views: [page], controls: [] });
  assert.equal(brief.views[0].accessibility, '07 - 13 декабря\nФизика');
  const card = compactView({ views: [{ url: 'https://school.mos.ru/diary/homeworks/homeworks/1_normal',
    accessibility: 'Школа\nО проекте\nДомашнее задание\nНазвание теста' }],
    controls: [{ id: 4, label: 'Написать нам' }, { id: 7, label: 'Перейти' }] });
  assert.deepEqual(card.controls, [{ id: 7, label: 'Перейти' }]);
  assert.match(card.views[0].accessibility, /Название теста/u);
});
