// Usage: node scripts/set-lan.mjs 192.168.1.20 [port]
// Adds http://<desktop LAN IP>:<port> to the network whitelist in app.json so the glasses app may call your desktop.
import { readFileSync, writeFileSync } from 'node:fs';

const [ip, port = '8787'] = process.argv.slice(2);
if (!ip || !/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) {
  console.error('Give the desktop LAN IPv4 address, e.g. node scripts/set-lan.mjs 192.168.1.20');
  process.exit(1);
}
const file = new URL('../app.json', import.meta.url);
const app = JSON.parse(readFileSync(file, 'utf8'));
const net = app.permissions.find((p) => p.name === 'network');
const origin = `http://${ip}:${port}`;
if (!net.whitelist.includes(origin)) net.whitelist.push(origin);
writeFileSync(file, JSON.stringify(app, null, 2) + '\n');
console.log(`whitelisted ${origin}`);
