const fs = require('fs');
const path = require('path');

const envPath = path.resolve(__dirname, '..', 'config.env');

if (!fs.existsSync(envPath)) {
  console.error('config.env not found at', envPath);
  process.exit(2);
}

const content = fs.readFileSync(envPath, 'utf8');
const lines = content.split(/\r?\n/).filter(Boolean);

const required = ['MONGO_URI'];
const found = {};

for (const line of lines) {
  if (line.trim().startsWith('#')) continue;
  const [k, ...rest] = line.split('=');
  if (!k) continue;
  found[k.trim()] = rest.join('=').trim();
}

let ok = true;
for (const key of required) {
  if (!found[key]) {
    console.error(`Missing required variable: ${key}`);
    ok = false;
  }
}

if (found.MONGO_URI && /<.+>/.test(found.MONGO_URI)) {
  console.error('MONGO_URI appears to contain placeholders with < >. Replace them with real values.');
  ok = false;
}

if (ok) {
  console.log('config.env looks good (basic checks passed).');
  process.exit(0);
} else {
  process.exit(1);
}
