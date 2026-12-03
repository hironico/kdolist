// Tests of the network safeguards of the link reader: node --test src/controller/
const test = require('node:test');
const assert = require('node:assert');

const { isPrivateAddress, checkUrl, UnsafeUrlError } = require('./shopiaNetwork');

test('private and local addresses are refused', () => {
  ['127.0.0.1', '10.1.2.3', '172.16.5.5', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
    '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1'].forEach((address) => {
    assert.strictEqual(isPrivateAddress(address), true, address);
  });
  ['8.8.8.8', '93.184.216.34', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'].forEach((address) => {
    assert.strictEqual(isPrivateAddress(address), false, address);
  });
});

test('checkUrl refuses dangerous addresses before any request', async () => {
  const refused = [
    'file:///etc/passwd', 'ftp://example.com/a', 'javascript:alert(1)', 'http://localhost/a', 'http://app.localhost/a',
    'http://127.0.0.1/a', 'http://[::1]/a', 'http://10.0.0.5/a', 'http://169.254.169.254/latest/meta-data',
    'http://user:pass@example.com/a', 'http://example.com:8080/a', 'https://example.com:22/a', 'http://printer.local/a',
    'http://2130706433/', 'http://0x7f.0.0.1/', 'not an url', '',
  ];
  for (const url of refused) {
    await assert.rejects(() => checkUrl(url), UnsafeUrlError, url);
  }
});

test('checkUrl accepts a public IP and gives the address to connect to', async () => {
  const target = await checkUrl('https://8.8.8.8/page');
  assert.strictEqual(target.address, '8.8.8.8');
  assert.strictEqual(target.family, 4);
});
