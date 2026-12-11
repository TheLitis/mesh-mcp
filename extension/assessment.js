// Match the instructions shown by the player, without reading the authoring data.
const formats = [
  ['singleChoice', /^выберите один|^одиночный выбор/iu],
  ['multipleChoice', /^выберите несколько|^множественный выбор/iu],
  ['number', /^введите ответ в числовое поле|^ввод числа/iu],
  ['text', /^напишите ответ в строке|^(?:одиночный ввод|ввод строки)/iu],
  ['multipleInputs', /^множественный ввод|^введите ответы в нескольких полях/iu],
  ['textGaps', /^ввод слов в тексте|^введите слова в пропуски|^впишите в пропуски подходящее по смыслу слово/iu],
  ['dropdownGaps', /^выпадающий список|^выберите.*в выпадающ.+списк/iu],
  ['dragGaps', /^заполните пропуски подходящими|^подстановка (?:слов|элементов)/iu],
  ['table', /^заполните пустые ячейки таблицы|^заполнение таблицы/iu],
  ['matching', /^установите соответствие|^один к одному/iu],
  ['grouping', /^распределите по группам|^распределение элементов по группам/iu],
  ['ordering', /^распределите объекты по порядку|^упорядочивание элементов|^расставьте этапы/iu],
  ['timeline', /^лента времени|^расположите события на ленте времени/iu],
  ['openResponse', /^открытый ответ|^дайте разв[её]рнутый ответ|^разв[её]рнутый ответ/iu],
];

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
  if (format === 'unknown') gaps.push('unknownFormat');
  if (!inputs.length) gaps.push('noAnswerControls');
  if (format === 'dragGaps' && !inputs.some(control => control.matching && control.placeholder)) {
    gaps.push('missingDropTargets');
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
