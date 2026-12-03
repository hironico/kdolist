/**
 * Network safeguards of the link reader of Shopia. The addresses come from
 * texts typed by users, so the server must never be led to its own network:
 * only http(s) on the standard ports, no credentials in the address, and a host
 * that resolves ONLY to public addresses.
 */
const dns = require('dns').promises;
const net = require('net');

class UnsafeUrlError extends Error {}

const ipv4ToNumber = (ip) => ip.split('.').reduce((total, part) => total * 256 + Number(part), 0);
const PRIVATE_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

/** True when the address is not a public Internet address (private, loopback, link local, multicast...). */
const isPrivateAddress = (address) => {
  if (net.isIPv4(address)) {
    const value = ipv4ToNumber(address);
    return PRIVATE_V4.some(([base, bits]) => {
      const start = ipv4ToNumber(base);
      return value >= start && value < start + 2 ** (32 - bits);
    });
  }
  if (net.isIPv6(address)) {
    const ip = address.toLowerCase();
    const dotted = ip.match(/^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
    if (dotted) return isPrivateAddress(dotted[1]);
    const hextets = ip.match(/^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hextets) {
      const high = parseInt(hextets[1], 16);
      const low = parseInt(hextets[2], 16);
      return isPrivateAddress(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
    }
    return ip === '::' || ip === '::1' || /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip) || /^ff/.test(ip) || /^2001:db8/.test(ip);
  }
  return true; // not an IP address: refused
};

const FORBIDDEN_HOST = /(^localhost$|\.localhost$|\.local$|\.internal$|\.lan$|\.home$)/;

/** Checks an address and returns { url, address, family } (the address to connect to), or throws UnsafeUrlError. */
const checkUrl = async (rawUrl) => {
  let url;
  try {
    url = new URL(rawUrl);
  } catch (_error) {
    throw new UnsafeUrlError('invalid address');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new UnsafeUrlError('protocol not allowed');
  if (url.username || url.password) throw new UnsafeUrlError('credentials in the address');
  if (url.port && url.port !== (url.protocol === 'https:' ? '443' : '80')) throw new UnsafeUrlError('port not allowed');

  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname || FORBIDDEN_HOST.test(hostname)) throw new UnsafeUrlError('host not allowed');

  let addresses;
  if (net.isIP(hostname)) {
    addresses = [{ address: hostname, family: net.isIPv6(hostname) ? 6 : 4 }];
  } else {
    addresses = await dns.lookup(hostname, { all: true }).catch(() => {
      throw new UnsafeUrlError('unknown host');
    });
  }
  if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new UnsafeUrlError('private address');
  }
  return { url, address: addresses[0].address, family: addresses[0].family };
};

module.exports = { checkUrl, isPrivateAddress, UnsafeUrlError };
