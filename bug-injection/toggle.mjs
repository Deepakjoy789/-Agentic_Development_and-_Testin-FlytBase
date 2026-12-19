#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const configPath = resolve(root, 'configuration', 'active-bugs.json');
const apiUrl = process.env.API_URL || 'http://localhost:4000';

const [, , action, bugId] = process.argv;

async function main() {
  if (!action || action === 'status') {
    const res = await fetch(`${apiUrl}/api/bugs`);
    const data = await res.json();
    console.log('Active bugs:', data.active.length ? data.active.join(', ') : '(none - healthy)');
    for (const b of data.bugs) {
      console.log(`  [${b.active ? 'ON ' : 'off'}] ${b.id} (L${b.level} ${b.category}): ${b.title}`);
    }
    return;
  }

  if (action === 'clear') {
    const res = await fetch(`${apiUrl}/api/bugs`, { method: 'DELETE' });
    const data = await res.json();
    writeFileSync(configPath, JSON.stringify({ activeBugs: data.active }, null, 2) + '\n');
    console.log('Cleared all active bugs.');
    return;
  }

  if ((action === 'enable' || action === 'disable') && bugId) {
    const res = await fetch(`${apiUrl}/api/bugs/${encodeURIComponent(bugId)}/${action}`, { method: 'POST' });
    if (!res.ok) {
      console.error(await res.text());
      process.exit(1);
    }
    const data = await res.json();
    writeFileSync(configPath, JSON.stringify({ activeBugs: data.active }, null, 2) + '\n');
    console.log(`${action.toUpperCase()} ${bugId}. Active:`, data.active);
    return;
  }

  if (action === 'file-only' && bugId) {
    const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    const set = new Set(cfg.activeBugs || []);
    set.add(bugId);
    writeFileSync(configPath, JSON.stringify({ activeBugs: [...set] }, null, 2) + '\n');
    console.log('Updated active-bugs.json:', [...set]);
    return;
  }

  console.error('Usage: node bug-injection/toggle.mjs <status|enable <BUG-ID>|disable <BUG-ID>|clear>');
  process.exit(1);
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
