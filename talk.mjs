// Try it without the glasses: type what you would say after "Hey Even".
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const { port, token } = JSON.parse(readFileSync(join(homedir(), '.g2-hub', 'config.json'), 'utf8'));
const screen = createInterface({ input: process.stdin, output: process.stdout, prompt: '\nHey Even... ' });
let open = true;
screen.on('close', () => { open = false; });
console.log('Type what you would say, starting with a name. Example: Codex, tell me a fun fact');
console.log('Type "bye" to stop.');
screen.prompt();
for await (const line of screen) {
  const text = line.trim();
  if (text.toLowerCase() === 'bye') break;
  if (text) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ messages: [{ role: 'user', content: text }] }),
      });
      const reply = await r.json();
      console.log(`\n  ${reply.choices?.[0].message.content ?? reply.error}`);
    } catch { console.log('\n  The relay is not running on this computer.'); }
  }
  if (open) screen.prompt();
}
screen.close();
