// Match the instructions shown by the player, without reading the authoring data.
const formats = [
  ['dropdownGaps', /^выпадающий список|^выберите.*в выпадающ.+списк/iu],
  ['singleChoice', /^выберите один|^одиночный выбор/iu],
  ['multipleChoice', /^выберите несколько|^множественный выбор/iu],
  ['number', /^введите ответ в числовое поле|^ввод числа/iu],
  ['text', /^напишите ответ в строке|^(?:одиночный ввод|ввод строки)/iu],
  ['multipleInputs', /^множественный ввод|^введите ответы в нескольких полях/iu],
  ['textGaps', /^ввод слов в тексте|^введите слова в пропуски|^впишите в пропуски подходящее по смыслу слово/iu],
  ['dragGaps', /^заполните пропуски подходящими|^подстановка (?:слов|элементов)/iu],
  ['table', /^заполните пустые ячейки таблицы|^заполнение таблицы/iu],
  ['matching', /^установите соответствие|^один к одному/iu],
  ['grouping', /^распределите по группам|^распределение элементов по группам/iu],
  ['ordering', /^распределите объекты по порядку|^упорядочивание элементов|^расставьте этапы/iu],
  ['timeline', /^(?:лента времени|расположите события на ленте времени|распределите события по времени|расстановка дат на временной ленте)/iu],
  ['openResponse', /^(?:открытый ответ|дайте разв[её]рнутый ответ|разв[её]рнутый ответ|введите ответ в текстовое поле|ответ с ручной проверкой)/iu],
];

export function describeGrading(texts) {
  const lines = texts.join('\n').split('\n').map(line => line.trim()).filter(Boolean);
  if (lines.some(line => /^вы уверены, что хотите\s+(?:выйти|завершить)/iu.test(line))) return undefined;
  const pending = lines.find(line => /^(?:ожида(?:ет|ют) проверки|на проверке|отправлено на проверку|проверяется учителем)[.!]?$/iu.test(line));
  const resultPage = lines.some(line => /^(?:тест пройден|тест заверш[её]н|результаты (?:теста|прохождения))[.!]?$/iu.test(line));
  if (!resultPage && lines.some(line => /^(?:ответить|изменить ответ|завершить досрочно)$/iu.test(line))) return undefined;
  if (!pending && !resultPage) return undefined;
  const score = lines.join(' ').match(/(?:^|\s)(\d+(?:[,.]\d+)?)\s*(?:\/|из)\s*(\d+(?:[,.]\d+)?)\s+балл/iu);
  return {
    status: pending ? 'pending_manual_review' : score ? 'graded' : 'completed',
    ...(pending && { label: pending }),
    ...(score && { earned: Number(score[1].replace(',', '.')), maximum: Number(score[2].replace(',', '.')) }),
  };
}

export function describeAssessment(texts, controls, { screenshot = false, media = false } = {}) {
  const lines = texts.join('\n').split('\n').map(line => line.trim()).filter(Boolean);
  const heading = lines.findIndex(line => /^задание\s+\d+$/iu.test(line));
  if (heading < 0) return undefined;
  const instruction = lines[heading + 1] ?? '';
  const prompt = lines[heading + 2] ?? '';
  let format = formats.find(([, pattern]) => pattern.test(instruction))?.[0] ?? 'unknown';
  if (format === 'matching' && formats.find(([name]) => name === 'grouping')[1].test(prompt)) format = 'grouping';
  const inputs = controls.filter(control => !control.disabled && (control.editable ||
    ['combobox', 'select', 'radio', 'checkbox', 'option'].includes(control.kind) || control.matching));
  const progress = lines.find(line => /^\d+\s*\/\s*\d+\s+отвечено$/iu.test(line))?.match(/\d+/g);
  const gaps = [];
  if (controls.some(control => control.overlappingMarker)) gaps.push('overlappingImageMarkers');
  if (format === 'unknown') gaps.push('unknownFormat');
  if (!inputs.length) gaps.push('noAnswerControls');
  if (format === 'dragGaps' && !inputs.some(control => control.matching && control.placeholder)) {
    gaps.push('missingDropTargets');
  }
  if (format === 'timeline' && !inputs.some(control => control.dropTarget || control.matching && !control.placeholder)) {
    gaps.push('missingTimelineTargets');
  }
  if (inputs.some(control => /^(?:ответ без названия)?$/iu.test(control.label) &&
      ['radio', 'checkbox'].includes(control.kind)) && !screenshot && !media) {
    gaps.push('unreadChoiceMedia');
  }
  return {
    number: Number(lines[heading].match(/\d+/)[0]),
    format,
    ...(instruction && { instruction }),
    ...(progress && { progress: { answered: Number(progress[0]), total: Number(progress[1]) } }),
    ...(gaps.length > 0 && { gaps }),
  };
}
