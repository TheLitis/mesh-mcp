import { bridgePort, readToken } from './bridge.mjs';

try {
  const response = await fetch('http://127.0.0.1:' + bridgePort + '/pair', {
    method: 'POST', headers: { authorization: 'Bearer ' + await readToken() },
    signal: AbortSignal.timeout(3000),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  console.log('Введите одноразовый код в настройках расширения МЭШ MCP. Он действует две минуты.');
  console.log(result.code);
} catch (error) {
  console.error(error.cause ? 'Проверьте, запущен ли локальный мост МЭШ MCP.' : error.message);
  process.exitCode = 1;
}
