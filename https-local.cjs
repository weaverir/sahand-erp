// Local LAN HTTPS launcher. Use only for controlled development/testing.
'use strict';
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

function isPrivateIPv4(ip) {
  if (net.isIP(ip) !== 4) return false;
  const [a,b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
function validateAddress(ip, interfaces = os.networkInterfaces()) {
  if (!isPrivateIPv4(ip) || !Object.values(interfaces).flat().some(n => n && n.address === ip && !n.internal)) {
    throw new Error('Use an assigned private IPv4 address of this PC.');
  }
  return ip;
}
function prepareHeaders(req, authority) {
  if (req.headers.host !== authority) return false;
  for (const k of Object.keys(req.headers)) {
    if (k === 'forwarded' || k.startsWith('x-forwarded-')) delete req.headers[k];
  }
  req.headers['x-forwarded-host'] = authority;
  req.headers['x-forwarded-proto'] = 'https';
  req.headers['x-forwarded-port'] = '3000';
  req.headers['x-forwarded-for'] = req.socket.remoteAddress || '';
  return true;
}
async function main() {
  const hostname = validateAddress(process.argv[2]);
  const port = 3000;
  const authority = `${hostname}:${port}`;
  const dir = path.join(__dirname);
  const pfxPath = process.env.SAHAND_TLS_PFX;
  const passphrase = process.env.SAHAND_TLS_PASSWORD;
  if (!pfxPath || !passphrase) throw new Error('Set SAHAND_TLS_PFX and SAHAND_TLS_PASSWORD first.');
  if (!fs.existsSync(path.join(dir, '.next', 'BUILD_ID'))) throw new Error('Run npm run build first.');
  process.env.NODE_ENV = 'production';
  const next = require('next');
  const server = https.createServer({pfx:fs.readFileSync(pfxPath), passphrase, minVersion:'TLSv1.2'});
  delete process.env.SAHAND_TLS_PASSWORD;
  const app = next({dev:false, dir, hostname, port, httpServer:server});
  const handle = app.getRequestHandler();
  await app.prepare();
  server.on('request', (req,res) => {
    if (!prepareHeaders(req, authority)) {
      res.writeHead(400, {'Content-Type':'text/plain', 'Cache-Control':'no-store'});
      res.end('Use https://' + authority);
      return;
    }
    Promise.resolve(handle(req,res)).catch(() => {
      if (!res.headersSent) { res.writeHead(500, {'Cache-Control':'no-store'}); res.end('Internal server error'); }
      else res.destroy();
    });
  });
  server.on('error', (err) => { console.error(err.message); process.exit(1); });
  server.listen(port, hostname, () => console.log(`Sahand ERP: https://${authority}`));
}
if (require.main === module) main().catch(err => { console.error(err.message); process.exitCode = 1; });
module.exports = {isPrivateIPv4, validateAddress, prepareHeaders};
