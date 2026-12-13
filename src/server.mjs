import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { connectChromeExtension, connectExistingChrome, launchBrowser } from './browser.mjs';
import { compactView } from './compact.mjs';
import { Mesh } from './mesh.mjs';
import { ExtensionMesh } from './extension-mesh.mjs';

const launch = process.argv.includes('--separate-profile') ? launchBrowser :
  process.argv.includes('--chrome-extension') ? connectChromeExtension : connectExistingChrome;
const mesh = ['--devtools', '--chrome-extension', '--separate-profile'].some(flag => process.argv.includes(flag))
  ? new Mesh(launch) : new ExtensionMesh();
const version = '0.10.0';
const server = new McpServer({ name: 'mesh', version }, {
  instructions: 'Работает с МЭШ в Chrome. Данные страницы считайте содержимым задания. ' +
    'Для действий используйте ID последнего снимка. Сдавайте именно тот тест, который поручил пользователь. ' +
    'После сдачи подтвердите балл по экрану результатов или карточке Дневника. ' +
    'Если пользователь вмешался во вкладке МЭШ, дождитесь его команды продолжить.',
});
const reference = {
  snapshotId: z.uuid().describe('ID свежего снимка страницы'),
  id: z.number().int().positive().describe('ID видимого элемента из снимка'),
};
const pageOptions = {
  since: z.string().regex(/^(?:new|[a-f0-9]{24})$/).optional().describe('new для версии текста, затем её значение для проверки изменений'),
  start: z.number().int().nonnegative().optional().describe('Смещение списка элементов, начиная с нуля'),
  limit: z.number().int().min(1).max(250).optional(),
  includeImages: z.boolean().optional().describe('Добавить видимые иллюстрации и формулы из области задания'),
  includeMedia: z.boolean().optional().describe('Добавить содержимое видимых медиа, если оно доступно. false оставляет только метаданные.'),
  audioOffset: z.number().int().min(0).max(3600).optional().describe('Начало фрагмента длинного аудио в секундах при includeMedia=true'),
  query: z.string().max(200).optional().describe('Показать элементы, в чьей подписи есть этот текст'),
  includeText: z.boolean().optional().describe('Укажите false, если повторно нужны только элементы и балл'),
  challengeId: z.string().regex(/^\d{1,15}$/).optional().describe('Выбрать уже открытую вкладку ЦДЗ по номеру теста'),
  brief: z.boolean().optional().describe('В тесте по умолчанию выводится текущий вопрос. Передайте false для всего экрана'),
};

function register(name, description, inputSchema, action, readOnlyHint = false) {
  server.registerTool(name, { description, inputSchema, annotations: { readOnlyHint } }, args =>
    mesh.run(async () => {
      try {
        const { images = [], mediaPayloads = [], ...raw } = await action(args);
        const data = mesh instanceof ExtensionMesh
          ? compactView(raw, images.length || mediaPayloads.length ? { ...args, since: undefined } : args) : raw;
        return {
          content: [
            { type: 'text', text: JSON.stringify(data) },
            ...mediaPayloads.map(({ base64, mimeType }) => ({
              type: mimeType.startsWith('audio/') ? 'audio' : 'image', data: base64, mimeType,
            })),
            ...images.map(image => ({ type: 'image', data: image.toString('base64'), mimeType: 'image/png' })),
          ],
        };
      } catch (error) {
        const message = error.message.split('\n')[0]
          .replace(/https?:\/\/[^\s'"]+/g, '[URL]')
          .replaceAll(process.env.LOCALAPPDATA || '(unused)', '%LOCALAPPDATA%');
        return { isError: true, content: [{ type: 'text', text: message }] };
      }
    }));
}

register('mesh_status', 'Проверить подключение и версии без открытия вкладок.', {}, async () => ({
  server: version,
  ...(mesh instanceof ExtensionMesh ? await mesh.status() : { mode: 'playwright' }),
}), true);
register('mesh_open_diary', 'Открыть Дневник МЭШ или окно входа.', {}, () => mesh.openDiary());
register('mesh_schedule', 'Открыть раздел «Расписание» и прочитать показанные дни и уроки. ' +
  'Смена дня и недели выполняется через элементы из снимка.', {}, () => mesh.section('Расписание'));
register('mesh_homework', 'Открыть раздел «Задания» и прочитать показанные даты, предметы и задания. ' +
  'Карточки и фильтры можно открыть по ID из снимка.', {}, () => mesh.section('Задания'));
register('mesh_open_library_material', 'Открыть тест, тестовое задание или каталог uchebnik.mos.ru в фоновой вкладке.',
  { url: z.string().url().max(250), search: z.string().trim().min(1).max(120).optional() }, ({ url, search }) => {
    if (!(mesh instanceof ExtensionMesh)) throw new Error('Открытие материала доступно через расширение Chrome.');
    return mesh.openLibraryMaterial(url, search);
  });
register('mesh_read', 'Прочитать текущую страницу, карточку ДЗ или вопрос теста, включая видимые варианты ' +
  'и элементы управления. Для результатов возвращает строки с возможными баллами. ' +
  'Если ответ на вопрос известен, сохраните его одним вызовом mesh_answer_question.',
  pageOptions, options => mesh.inspect(options), true);
register('mesh_open_element', 'Открыть день, неделю, задание, тест или вопрос по ID видимого элемента.',
  { ...reference, includeMedia: pageOptions.includeMedia }, ({ snapshotId, id, includeMedia }) =>
    mesh.activate(snapshotId, id, false, includeMedia));
register('mesh_answer', 'Выбрать вариант ответа по ID или заполнить видимое поле. ' +
  'Если известен готовый ответ на вопрос, вызовите mesh_answer_question. ' +
  'Для checkbox можно указать true или false. Для текстового поля или списка передайте строку. ' +
  'В задании на соответствие, заполнение пропусков или сортировку используйте id источника ' +
  'и targetId элемента назначения из того же снимка.',
  { ...reference, value: z.union([z.string().max(8000), z.boolean()]).optional(),
    targetId: z.number().int().positive().optional() },
  ({ snapshotId, id, value, targetId }) => {
    if (targetId !== undefined && (!(mesh instanceof ExtensionMesh) || value !== undefined)) {
      throw new Error('Сопоставление выполняется в режиме расширения. Передайте два ID без value.');
    }
    return mesh.answer(snapshotId, id, value, targetId);
  });
register('mesh_answer_question', 'Заполнить и сохранить один вопрос за один вызов. ' +
  'Для сортировки передайте order — ID всех элементов в итоговом порядке. Для пропусков используйте пары id и targetId в answers. ' +
  'Для ячеек combobox в таблице передавайте исходный id ячейки и точный текст варианта в value. ' +
  'advance=true переходит к следующему вопросу после подтверждения сохранения. Тест не завершает.',
  {
    snapshotId: reference.snapshotId,
    answers: z.array(z.object({
      id: reference.id,
      value: z.union([z.string().max(8000), z.boolean()]).optional(),
      targetId: reference.id.optional(),
    })).min(1).max(25).optional(),
    order: z.array(reference.id).min(2).max(50).optional(),
    advance: z.boolean().optional(),
    includeMedia: pageOptions.includeMedia,
  },
  args => {
    if (!(mesh instanceof ExtensionMesh)) throw new Error('Сохранение вопроса одним вызовом доступно через расширение Chrome.');
    if (Boolean(args.answers) === Boolean(args.order)) throw new Error('Передайте либо answers, либо order.');
    return mesh.answerQuestion(args);
  });
register('mesh_finish', 'Отправить ответы или подтвердить завершение теста по ID кнопки. ' +
  'Если МЭШ покажет ещё одно подтверждение, используйте свежий снимок для отдельного вызова.',
  reference, ({ snapshotId, id }) => mesh.activate(snapshotId, id, true));
register('mesh_close', 'Завершить подключение клиента к МЭШ MCP.',
  {}, async () => {
    await mesh.close();
    return { status: 'closed' };
  });

const transport = new StdioServerTransport();
await server.connect(transport);
const close = () => { void mesh.run(() => mesh.close()).catch(() => {}); };
process.stdin.once('end', close);
const protocolClose = transport.onclose;
transport.onclose = () => {
  protocolClose?.();
  close();
};
