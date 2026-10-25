// Minimal, self-contained MD5 + Unix "$1$" MD5-crypt implementation.
// No external dependencies. Verified against the router's own $rpc.$response()
// output (md5crypt + response hash matched byte-for-byte for a test password).

function md5(bytes) {
  // bytes: Uint8Array or string (UTF-8 encoded if string)
  if (typeof bytes === "string") bytes = new TextEncoder().encode(bytes);
  function rotl(x, c) { return (x << c) | (x >>> (32 - c)); }
  const s = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,
             5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,
             4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,
             6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  const K = new Int32Array(64);
  for (let i = 0; i < 64; i++) K[i] = (Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296)) | 0;

  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;

  const msgLen = bytes.length;
  const bitLen = msgLen * 8;
  let padLen = (msgLen % 64 < 56) ? (56 - (msgLen % 64)) : (120 - (msgLen % 64));
  const total = msgLen + padLen + 8;
  const buf = new Uint8Array(total);
  buf.set(bytes, 0);
  buf[msgLen] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, bitLen >>> 0, true);
  dv.setUint32(total - 4, Math.floor(bitLen / 4294967296) >>> 0, true);

  for (let chunk = 0; chunk < total; chunk += 64) {
    const M = new Int32Array(16);
    for (let i = 0; i < 16; i++) M[i] = dv.getInt32(chunk + i * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + M[g]) | 0;
      A = D; D = C; C = B;
      B = (B + rotl(F, s[i])) | 0;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }

  function toHexLE(n) {
    const out = new Uint8Array(4);
    new DataView(out.buffer).setInt32(0, n, true);
    return Array.from(out).map(b => b.toString(16).padStart(2, "0")).join("");
  }
  return toHexLE(a0) + toHexLE(b0) + toHexLE(c0) + toHexLE(d0);
}

function md5bytes(bytesArrayOfArrays) {
  // Accepts an array of Uint8Array/string chunks, concatenates, returns raw 16-byte digest.
  let total = 0;
  const parts = bytesArrayOfArrays.map(p => typeof p === "string" ? new TextEncoder().encode(p) : p);
  parts.forEach(p => total += p.length);
  const all = new Uint8Array(total);
  let off = 0;
  parts.forEach(p => { all.set(p, off); off += p.length; });
  const hex = md5(all);
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

// Standard Unix "$1$" MD5-crypt (Poul-Henning Kamp's algorithm; identical core to Apache apr1).
function md5crypt(password, salt, magic) {
  magic = magic || "$1$";
  const pw = new TextEncoder().encode(password);
  const st = new TextEncoder().encode(salt);

  let ctxFinal = md5bytes([pw, st, pw]);
  let parts = [pw, magic, st];
  let pl = pw.length;
  while (pl > 0) {
    parts.push(ctxFinal.slice(0, Math.min(16, pl)));
    pl -= 16;
  }
  let i = pw.length;
  while (i) {
    if (i & 1) parts.push(new Uint8Array([0]));
    else parts.push(pw.slice(0, 1));
    i >>= 1;
  }
  let final = md5bytes(parts);

  for (let r = 0; r < 1000; r++) {
    let p2 = [];
    if (r & 1) p2.push(pw); else p2.push(final);
    if (r % 3) p2.push(st);
    if (r % 7) p2.push(pw);
    if (r & 1) p2.push(final); else p2.push(pw);
    final = md5bytes(p2);
  }

  const itoa64 = "./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  function enc3(a, b, c) {
    let v = (final[a] << 16) | (final[b] << 8) | final[c];
    let r = "";
    for (let k = 0; k < 4; k++) { r += itoa64[v & 0x3f]; v >>>= 6; }
    return r;
  }
  let out = enc3(0, 6, 12) + enc3(1, 7, 13) + enc3(2, 8, 14) + enc3(3, 9, 15) + enc3(4, 10, 5);
  let v = final[11], tail = "";
  for (let k = 0; k < 2; k++) { tail += itoa64[v & 0x3f]; v >>>= 6; }
  out += tail;

  return magic + salt + "$" + out;
}

function randomChallenge(len) {
  len = len || 31;
  const s = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let out = "";
  const arr = new Uint32Array(len);
  crypto.getRandomValues(arr);
  for (let i = 0; i < len; i++) out += s[arr[i] % s.length];
  return out;
}

// Mirrors $rpc.$response(password, salt, challenge) from the router's own 01-juci.js.
function loginResponse(password, salt, serverChallenge) {
  const hash = md5crypt(password, salt);
  const clientChallenge = randomChallenge(31);
  const response = md5(clientChallenge + serverChallenge + hash);
  return { hash, challenge: clientChallenge, response };
}
