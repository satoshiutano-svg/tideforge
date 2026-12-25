// Tideforge tiny binary prelude: Node shims + TS subset stripper for the QuickJS host.
// Runs before the bundled CLI (scripts/build-tiny.mjs concatenates prelude + cli bundle).
(function () {
  "use strict";
  var N = globalThis.__native;
  var PLATFORM = N.platform;
  var IS_WIN = PLATFORM === "win32";

  function toSlashes(p) { return String(p).replace(/\\/g, "/"); }

  function utf8Encode(str) {
    return new Uint8Array(N.utf8Encode(String(str)));
  }

  function utf8Decode(bytes) {
    return N.utf8Decode(toAB(toU8(bytes)));
  }

  function latin1Decode(bytes) {
    var out = "", chunk = [];
    for (var i = 0; i < bytes.length; i++) {
      chunk.push(bytes[i]);
      if (chunk.length >= 4096) { out += String.fromCharCode.apply(null, chunk); chunk = []; }
    }
    if (chunk.length) out += String.fromCharCode.apply(null, chunk);
    return out;
  }

  function toU8(data) {
    if (typeof data === "string") return utf8Encode(data);
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView && ArrayBuffer.isView(data)) {
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }
    if (data && typeof data.length === "number") return new Uint8Array(data);
    throw new TypeError("unsupported data for byte conversion");
  }

  function toAB(u8) {
    if (u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength) return u8.buffer;
    var copy = new Uint8Array(u8.byteLength);
    copy.set(u8);
    return copy.buffer;
  }

  // --- Math.hypot matching V8 (QuickJS/libm hypot differs by 1 ulp) ---------
  // Mirrors V8's FastMathHypot (2-3 args) and Kahan summation slow path, so
  // GLB camera quaternions serialize byte-identically to Node.
  globalThis.Math.hypot = function hypot() {
    var len = arguments.length;
    if (len === 0) return 0;
    var abs = [];
    for (var i = 0; i < len; i++) abs.push(Math.abs(Number(arguments[i])));
    if (len === 1) return abs[0];
    if (len === 2) {
      var a2 = abs[0], b2 = abs[1];
      if (a2 === Infinity || b2 === Infinity) return Infinity;
      var max2 = Math.max(a2, b2);
      if (Number.isNaN(max2)) return NaN;
      if (max2 === 0) return 0;
      return Math.sqrt((a2 / max2) * (a2 / max2) + (b2 / max2) * (b2 / max2)) * max2;
    }
    if (len === 3) {
      var a3 = abs[0], b3 = abs[1], c3 = abs[2];
      if (a3 === Infinity || b3 === Infinity || c3 === Infinity) return Infinity;
      var max3 = Math.max(a3, b3, c3);
      if (Number.isNaN(max3)) return NaN;
      if (max3 === 0) return 0;
      var pa = (a3 / max3) * (a3 / max3), pb = (b3 / max3) * (b3 / max3);
      var comp = (pa + pb) - pa - pb;
      var pc = (c3 / max3) * (c3 / max3) - comp;
      return Math.sqrt(pa + pb + pc) * max3;
    }
    var oneArgIsNaN = false, max = 0;
    for (var j = 0; j < len; j++) {
      var x = abs[j];
      if (Number.isNaN(x)) oneArgIsNaN = true;
      else if (x > max) max = x;
    }
    if (max === Infinity) return Infinity;
    if (oneArgIsNaN) return NaN;
    if (max === 0) return 0;
    var sum = 0, compensation = 0;
    for (var k = 0; k < len; k++) {
      var n = abs[k] / max;
      var summand = n * n - compensation;
      var preliminary = sum + summand;
      compensation = (preliminary - sum) - summand;
      sum = preliminary;
    }
    return Math.sqrt(sum) * max;
  };

  // --- Number.toLocaleString("en-US") without Intl (QuickJS has no ICU) ------
  Number.prototype.toLocaleString = function toLocaleString() {
    var n = Number(this);
    if (!isFinite(n)) return String(n);
    if (n !== Math.round(n) || Math.abs(n) >= 1e21) return String(n);
    var neg = n < 0;
    var digits = String(Math.abs(n));
    var out = "";
    for (var i = 0; i < digits.length; i++) {
      if (i > 0 && (digits.length - i) % 3 === 0) out += ",";
      out += digits.charAt(i);
    }
    return neg ? "-" + out : out;
  };

  // --- path (POSIX + Windows; paths are kept in '/'-normalized form) --------
  function pathRootLen(p) {
    if (p.length >= 3 && p.charCodeAt(1) === 58 && p.charAt(2) === "/") {
      var cc = p.charCodeAt(0);
      if ((cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122)) return 3;
    }
    if (p.charAt(0) === "/") return 1;
    return 0;
  }

  function normalizePath(p) {
    p = toSlashes(p);
    var rootLen = pathRootLen(p);
    var root = p.slice(0, rootLen);
    var parts = p.slice(rootLen).split("/");
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part || part === ".") continue;
      if (part === "..") {
        if (out.length && out[out.length - 1] !== "..") out.pop();
        else if (!rootLen) out.push("..");
      } else out.push(part);
    }
    var r = root + out.join("/");
    return r || ".";
  }

  var pathShim = {
    sep: "/",
    delimiter: IS_WIN ? ";" : ":",
    resolve: function () {
      var resolved = "";
      for (var i = arguments.length - 1; i >= -1; i--) {
        var p;
        if (i >= 0) {
          if (arguments[i] === undefined || arguments[i] === null) continue;
          p = toSlashes(String(arguments[i]));
        } else {
          p = toSlashes(N.cwd());
        }
        if (!p) continue;
        resolved = resolved ? p + "/" + resolved : p;
        if (pathRootLen(p) > 0) break;
      }
      if (pathRootLen(resolved) === 0) resolved = toSlashes(N.cwd()) + "/" + resolved;
      return normalizePath(resolved);
    },
    normalize: function (p) { return normalizePath(String(p)); },
    join: function () {
      var parts = [];
      for (var i = 0; i < arguments.length; i++) {
        var a = arguments[i];
        if (a === undefined || a === null || a === "") continue;
        parts.push(toSlashes(String(a)));
      }
      return normalizePath(parts.join("/"));
    },
    dirname: function (p) {
      var n = normalizePath(String(p));
      var rootLen = pathRootLen(n);
      var rest = n.slice(rootLen);
      if (!rest) return n;
      var idx = rest.lastIndexOf("/");
      if (idx < 0) return rootLen ? n.slice(0, rootLen) : ".";
      var dir = rest.slice(0, idx);
      return rootLen ? n.slice(0, rootLen) + dir : dir;
    },
    basename: function (p, ext) {
      var n = normalizePath(String(p));
      var rootLen = pathRootLen(n);
      var rest = n.slice(rootLen);
      var idx = rest.lastIndexOf("/");
      var base = idx >= 0 ? rest.slice(idx + 1) : rest;
      if (ext && base.length >= ext.length && base.slice(base.length - ext.length) === ext) base = base.slice(0, base.length - ext.length);
      return base;
    },
    extname: function (p) {
      var base = pathShim.basename(String(p));
      var idx = base.lastIndexOf(".");
      if (idx <= 0) return "";
      return base.slice(idx);
    },
    isAbsolute: function (p) { return pathRootLen(toSlashes(String(p))) > 0; },
    relative: function (from, to) {
      var f = pathShim.resolve(from), t = pathShim.resolve(to);
      var fr = pathRootLen(f), tr = pathRootLen(t);
      if (f.slice(0, fr) !== t.slice(0, tr)) return t;
      var fa = f.slice(fr) ? f.slice(fr).split("/") : [];
      var ta = t.slice(tr) ? t.slice(tr).split("/") : [];
      var i = 0;
      while (i < fa.length && i < ta.length && fa[i] === ta[i]) i++;
      var up = [];
      for (var j = i; j < fa.length; j++) up.push("..");
      return up.concat(ta.slice(i)).join("/");
    },
  };
  globalThis.__pathShim = pathShim;

  // --- fs -------------------------------------------------------------------
  var fsShim = {
    existsSync: function (p) { return N.exists(String(p)); },
    readFileSync: function (p, opts) {
      var enc = typeof opts === "string" ? opts : (opts && opts.encoding);
      var u8 = new Uint8Array(N.readFile(String(p)));
      if (enc) {
        var e = String(enc).toLowerCase();
        if (e === "utf8" || e === "utf-8") return utf8Decode(u8);
        if (e === "latin1" || e === "binary") return latin1Decode(u8);
      }
      return u8;
    },
    writeFileSync: function (p, data) {
      N.writeFile(String(p), toAB(toU8(data)));
    },
    mkdirSync: function (p) { N.mkdir(String(p)); },
    rmSync: function (p) { N.rmrf(String(p)); },
    mkdtempSync: function (prefix) { return N.mkdtemp(String(prefix)); },
    readdirSync: function (p) {
      var arr = N.readdir(String(p));
      var out = [];
      for (var i = 0; i < arr.length; i++) out.push(arr[i]);
      return out;
    },
    statSync: function (p) {
      var st = N.stat(String(p));
      return {
        size: st.size,
        isDirectory: function () { return st.isDir; },
        isFile: function () { return st.isFile; },
      };
    },
  };

  var osShim = {
    tmpdir: function () {
      if (IS_WIN) {
        var t = N.getenv("TMP") || N.getenv("TEMP") || N.getenv("USERPROFILE");
        return t ? toSlashes(t) : "C:/Windows/Temp";
      }
      return N.getenv("TMPDIR") || N.getenv("TMP") || N.getenv("TEMP") || "/tmp";
    },
    homedir: function () {
      if (IS_WIN) {
        var p = N.getenv("USERPROFILE") || N.getenv("HOME");
        return p ? toSlashes(p) : "C:/";
      }
      return N.getenv("HOME") || "/";
    },
    availableParallelism: function () { return N.availableParallelism(); },
    platform: function () { return PLATFORM; },
    EOL: IS_WIN ? "\r\n" : "\n",
  };

  // --- crypto / zlib --------------------------------------------------------
  var cryptoShim = {
    createHash: function (alg) {
      if (alg !== "sha256") throw new Error("unsupported hash " + alg);
      var chunks = [];
      return {
        update: function (v) { chunks.push(toU8(v).slice()); return this; },
        digest: function (enc) {
          var total = 0;
          for (var i = 0; i < chunks.length; i++) total += chunks[i].length;
          var all = new Uint8Array(total), o = 0;
          for (var j = 0; j < chunks.length; j++) { all.set(chunks[j], o); o += chunks[j].length; }
          var hex = N.sha256(toAB(all));
          if (enc === "hex" || enc === undefined) return hex;
          if (enc === "base64") return b64encode(hexToBytes(hex));
          return hexToBytes(hex);
        },
      };
    },
  };
  function hexToBytes(hex) {
    var out = new Uint8Array(hex.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return out;
  }

  var zlibShim = {
    deflateSync: function (data, opts) {
      var lvl = opts && typeof opts.level === "number" ? opts.level : 6;
      return new Uint8Array(N.deflate(toAB(toU8(data)), lvl));
    },
    inflateSync: function (data) {
      return new Uint8Array(N.inflate(toAB(toU8(data))));
    },
  };

  // --- base64 / Buffer / Text* ---------------------------------------------
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  function b64decode(str) {
    str = String(str).replace(/[^A-Za-z0-9+/=]/g, "");
    var out = [];
    for (var i = 0; i < str.length; i += 4) {
      var a = B64.indexOf(str.charAt(i)), b = B64.indexOf(str.charAt(i + 1));
      var c = str.charAt(i + 2) === "=" ? 64 : B64.indexOf(str.charAt(i + 2));
      var d = str.charAt(i + 3) === "=" ? 64 : B64.indexOf(str.charAt(i + 3));
      if (a < 0 || b < 0) break;
      out.push((a << 2) | (b >> 4));
      if (c !== 64) out.push(((b & 15) << 4) | (c >> 2));
      if (d !== 64) out.push(((c & 3) << 6) | d);
    }
    return new Uint8Array(out);
  }
  function b64encode(bytes) {
    var out = "";
    for (var i = 0; i < bytes.length; i += 3) {
      var b0 = bytes[i], b1 = i + 1 < bytes.length ? bytes[i + 1] : -1, b2 = i + 2 < bytes.length ? bytes[i + 2] : -1;
      out += B64.charAt(b0 >> 2);
      out += B64.charAt(((b0 & 3) << 4) | (b1 < 0 ? 0 : b1 >> 4));
      out += b1 < 0 ? "=" : B64.charAt(((b1 & 15) << 2) | (b2 < 0 ? 0 : b2 >> 6));
      out += b2 < 0 ? "=" : B64.charAt(b2 & 63);
    }
    return out;
  }
  globalThis.Buffer = {
    byteLength: function (s) { return typeof s === "string" ? N.utf8ByteLength(s) : (s.byteLength || s.length || 0); },
    from: function (v, enc) {
      if (typeof v === "string") {
        if (enc === "base64") return b64decode(v);
        if (enc === "hex") return hexToBytes(v);
        return utf8Encode(v);
      }
      return toU8(v).slice();
    },
    alloc: function (n) { return new Uint8Array(n); },
    concat: function (arr) {
      var total = 0, i;
      for (i = 0; i < arr.length; i++) total += arr[i].length;
      var out = new Uint8Array(total), o = 0;
      for (i = 0; i < arr.length; i++) { out.set(arr[i], o); o += arr[i].length; }
      return out;
    },
    isBuffer: function () { return false; },
  };
  globalThis.atob = function (s) { return latin1Decode(b64decode(String(s))); };
  globalThis.btoa = function (s) {
    var str = String(s);
    var u8 = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) u8[i] = str.charCodeAt(i) & 255;
    return b64encode(u8);
  };
  globalThis.TextEncoder = function () {
    this.encode = function (s) { return utf8Encode(s); };
  };
  globalThis.TextDecoder = function (label) {
    var lab = String(label || "utf-8").toLowerCase();
    this.decode = function (bytes) {
      var u8 = toU8(bytes);
      if (lab === "latin1" || lab === "iso-8859-1" || lab === "binary") return latin1Decode(u8);
      return utf8Decode(u8);
    };
  };

  // --- console / process / performance -------------------------------------
  function fmtArgs(args) {
    var parts = [];
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      if (typeof a === "string") parts.push(a);
      else if (a === null) parts.push("null");
      else if (a === undefined) parts.push("undefined");
      else if (typeof a === "object" && typeof a.stack === "string") parts.push(a.stack);
      else if (typeof a === "object") {
        try { parts.push(JSON.stringify(a)); } catch (e) { parts.push(String(a)); }
      } else parts.push(String(a));
    }
    return parts.join(" ");
  }
  globalThis.console = {
    log: function () { N.writeOut(fmtArgs(arguments) + "\n"); },
    warn: function () { N.writeErr(fmtArgs(arguments) + "\n"); },
    error: function () { N.writeErr(fmtArgs(arguments) + "\n"); },
  };
  globalThis.performance = { now: function () { return N.now(); } };

  var envProxy = new Proxy({}, {
    get: function (_t, p) { if (typeof p !== "string") return undefined; var v = N.getenv(p); return v === null ? undefined : v; },
    set: function (_t, p, v) { N.setenv(String(p), String(v)); return true; },
    has: function (_t, p) { return typeof p === "string" && N.getenv(p) !== null; },
    deleteProperty: function (_t, p) { N.unsetenv(String(p)); return true; },
    ownKeys: function () { return N.environ(); },
    getOwnPropertyDescriptor: function (_t, p) {
      var v = typeof p === "string" ? N.getenv(p) : null;
      if (v === null) return undefined;
      return { value: v, enumerable: true, configurable: true, writable: true };
    },
  });

  function makeEmitter() {
    var listeners = {};
    return {
      on: function (name, fn) { (listeners[name] || (listeners[name] = [])).push(fn); return this; },
      once: function (name, fn) {
        var self = this;
        function wrapped() { self.off(name, wrapped); fn.apply(null, arguments); }
        wrapped.__orig = fn;
        return this.on(name, wrapped);
      },
      off: function (name, fn) {
        var arr = listeners[name];
        if (!arr) return this;
        for (var i = arr.length - 1; i >= 0; i--) {
          if (arr[i] === fn || arr[i].__orig === fn) arr.splice(i, 1);
        }
        return this;
      },
      removeListener: function (name, fn) { return this.off(name, fn); },
      emit: function (name) {
        var arr = listeners[name];
        if (!arr || !arr.length) return false;
        var args = Array.prototype.slice.call(arguments, 1);
        arr = arr.slice();
        for (var i = 0; i < arr.length; i++) arr[i].apply(this, args);
        return true;
      },
      listenerCount: function (name) { return listeners[name] ? listeners[name].length : 0; },
    };
  }

  var stdinObj = makeEmitter();
  stdinObj.setEncoding = function () { return stdinObj; };
  stdinObj.resume = function () { return stdinObj; };
  stdinObj.pause = function () { return stdinObj; };
  stdinObj.isTTY = false;

  var proc = {
    argv: N.argv,
    execPath: N.execPath,
    env: envProxy,
    platform: PLATFORM,
    arch: N.arch,
    version: "v22.18.0",
    exitCode: 0,
    cwd: function () { return N.cwd(); },
    emitWarning: function () {},
    on: function () { return proc; },
    stdout: { write: function (s) { N.writeOut(String(s)); return true; }, isTTY: false },
    stderr: { write: function (s) { N.writeErr(String(s)); return true; }, isTTY: false },
    stdin: stdinObj,
    exit: function (code) { proc.exitCode = code === undefined ? 0 : code; },
  };
  globalThis.process = proc;
  globalThis.global = globalThis;

  // --- TS subset stripper ---------------------------------------------------
  function stripTypeScript(src) {
    var toks = [];
    var i = 0, n = src.length;
    var prevSig = "";
    function isIdStart(c) {
      var cc = c.charCodeAt(0);
      return (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122) || cc === 95 || cc === 36;
    }
    function isIdPart(c) {
      var cc = c.charCodeAt(0);
      return (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122) || cc === 95 || cc === 36 || (cc >= 48 && cc <= 57);
    }
    function regexAllowed() {
      if (!prevSig) return true;
      return ["(", ",", "=", ":", "[", "!", "&", "|", "?", "{", ";", "}", "return", "=>", "+", "-", "*", "%", "<", ">", "~", "^"].indexOf(prevSig) >= 0;
    }
    while (i < n) {
      var c = src.charAt(i);
      if (c === " " || c === "\t" || c === "\r" || c === "\n") {
        var j = i + 1;
        while (j < n) {
          var wc = src.charCodeAt(j);
          if (wc === 32 || wc === 9 || wc === 10 || wc === 13) j++;
          else break;
        }
        toks.push({ t: "ws", s: src.slice(i, j) });
        i = j;
        continue;
      }
      if (c === "/" && src.charAt(i + 1) === "/") {
        var j2 = src.indexOf("\n", i);
        if (j2 < 0) j2 = n;
        toks.push({ t: "comment", s: src.slice(i, j2) });
        i = j2;
        continue;
      }
      if (c === "/" && src.charAt(i + 1) === "*") {
        var j3 = src.indexOf("*/", i + 2);
        j3 = j3 < 0 ? n : j3 + 2;
        toks.push({ t: "comment", s: src.slice(i, j3) });
        i = j3;
        continue;
      }
      if (c === "'" || c === '"') {
        var j4 = i + 1;
        while (j4 < n) {
          if (src.charAt(j4) === "\\") { j4 += 2; continue; }
          if (src.charAt(j4) === c) { j4++; break; }
          j4++;
        }
        var st = { t: "str", s: src.slice(i, j4) };
        toks.push(st); prevSig = st.s; i = j4; continue;
      }
      if (c === "`") {
        var j5 = i + 1;
        while (j5 < n) {
          if (src.charAt(j5) === "\\") { j5 += 2; continue; }
          if (src.charAt(j5) === "`") { j5++; break; }
          j5++;
        }
        var st2 = { t: "tpl", s: src.slice(i, j5) };
        toks.push(st2); prevSig = st2.s; i = j5; continue;
      }
      if (c === "/" && regexAllowed()) {
        var j6 = i + 1, inClass = false;
        while (j6 < n) {
          var ch = src.charAt(j6);
          if (ch === "\\") { j6 += 2; continue; }
          if (ch === "[") inClass = true;
          else if (ch === "]") inClass = false;
          else if (ch === "/" && !inClass) { j6++; break; }
          else if (ch === "\n") break;
          j6++;
        }
        while (j6 < n) { var fc = src.charCodeAt(j6); if ((fc >= 65 && fc <= 90) || (fc >= 97 && fc <= 122)) j6++; else break; }
        var rt = { t: "regex", s: src.slice(i, j6) };
        toks.push(rt); prevSig = rt.s; i = j6; continue;
      }
      if (isIdStart(c)) {
        var j7 = i + 1;
        while (j7 < n && isIdPart(src.charAt(j7))) j7++;
        var it = { t: "id", s: src.slice(i, j7) };
        toks.push(it); prevSig = it.s; i = j7; continue;
      }
      if (c >= "0" && c <= "9") {
        var j8 = i + 1;
        while (j8 < n) {
          var nc = src.charCodeAt(j8);
          if ((nc >= 48 && nc <= 57) || (nc >= 97 && nc <= 102) || (nc >= 65 && nc <= 70) || nc === 120 || nc === 88 || nc === 111 || nc === 79 || nc === 98 || nc === 66 || nc === 101 || nc === 69 || nc === 46 || nc === 95) j8++;
          else break;
        }
        var nt = { t: "num", s: src.slice(i, j8) };
        toks.push(nt); prevSig = nt.s; i = j8; continue;
      }
      var p = c;
      var two = src.slice(i, i + 2);
      if (src.slice(i, i + 3) === "...") p = "...";
      else if (two === "=>" || two === "?." || two === "??") p = two;
      var pt = { t: "punct", s: p };
      toks.push(pt); prevSig = p; i += p.length;
    }

    var sig = [];
    for (var ti = 0; ti < toks.length; ti++) {
      if (toks[ti].t !== "ws" && toks[ti].t !== "comment") sig.push(ti);
    }
    var del = new Array(toks.length);
    for (var di = 0; di < toks.length; di++) del[di] = false;
    function stok(k) { return toks[sig[k]]; }
    function sstr(k) { return k >= 0 && k < sig.length ? toks[sig[k]].s : ""; }
    function markDel(k) { del[sig[k]] = true; }

    var match = {};
    var stack = [];
    for (var pi = 0; pi < sig.length; pi++) {
      var ps = sstr(pi);
      if (ps === "(") stack.push(pi);
      else if (ps === ")") { var open = stack.pop(); if (open !== undefined) match[open] = pi; }
    }

    function consumeType(from, stop, mode) {
      var depth = 0, k = from;
      while (k < stop) {
        var t = sstr(k);
        if (depth === 0) {
          if (mode === "param" && (t === "," || t === "=")) break;
          if (mode === "var" && (t === "=" || t === ";" || t === ",")) break;
          if (mode === "return" && (t === "{" || t === "=>")) break;
          if (mode === "as" && [",", ")", "]", "}", ";", "?", ":", "=", "=>", "&&", "||", "+", "-", "*", "/", "%", "<", ">", "==", "!="].indexOf(t) >= 0) break;
        }
        if (t === "<" || t === "[" || t === "(" || t === "{") depth++;
        else if (t === ">" || t === "]" || t === ")" || t === "}") {
          if (depth === 0) break;
          depth--;
        }
        k++;
      }
      return k;
    }

    var CONTROL = { if: 1, for: 1, while: 1, switch: 1, catch: 1, with: 1, function: 1, return: 1, typeof: 1, await: 1, new: 1, delete: 1, void: 1, throw: 1, import: 1 };
    var openKeys = [];
    for (var key in match) openKeys.push(+key);
    openKeys.sort(function (a, b) { return a - b; });

    for (var oi = 0; oi < openKeys.length; oi++) {
      var o = openKeys[oi], c = match[o];
      var prev = o > 0 ? sstr(o - 1) : "";
      var prev2 = o > 1 ? sstr(o - 2) : "";
      var isParam = false;
      if (prev === "function" || (o > 0 && stok(o - 1).t === "id" && prev2 === "function")) isParam = true;
      else {
        var la = c + 1;
        if (la < sig.length && sstr(la) === ":") la = consumeType(la + 1, sig.length, "return");
        if (la < sig.length && sstr(la) === "=>") isParam = true;
        else if (c + 1 < sig.length && sstr(c + 1) === "{" && o > 0 && stok(o - 1).t === "id" && !CONTROL[prev]) isParam = true;
      }
      if (!isParam) continue;

      var depth = 0;
      for (var k = o + 1; k < c; k++) {
        var t = sstr(k);
        if (t === "(" || t === "[" || t === "{") { depth++; continue; }
        if (t === ")" || t === "]" || t === "}") { depth--; continue; }
        if (depth !== 0 || t !== ":") continue;
        var p = k - 1, optIdx = -1;
        if (p >= o + 1 && sstr(p) === "?") { optIdx = p; p--; }
        if (p < o + 1 || stok(p).t !== "id") continue;
        var before = p - 1 >= o + 1 ? sstr(p - 1) : "(";
        if (before !== "(" && before !== "," && before !== "...") continue;
        var end = consumeType(k + 1, c, "param");
        if (optIdx >= 0) markDel(optIdx);
        for (var q = k; q < end; q++) markDel(q);
        k = end - 1;
      }
      if (c + 1 < sig.length && sstr(c + 1) === ":") {
        var endr = consumeType(c + 2, sig.length, "return");
        for (var qr = c + 1; qr < endr; qr++) markDel(qr);
      }
    }

    for (var vi = 0; vi < sig.length; vi++) {
      var vs = sstr(vi);
      if (vs !== "const" && vs !== "let" && vs !== "var") continue;
      var vdepth = 0;
      for (var vj = vi + 1; vj < sig.length; vj++) {
        var vt = sstr(vj);
        if (vdepth === 0 && (vt === ";" || vt === ")" || vt === "]" || vt === "}")) break;
        if (vt === "(" || vt === "[" || vt === "{") { vdepth++; continue; }
        if (vt === ")" || vt === "]" || vt === "}") { vdepth--; continue; }
        if (vdepth === 0 && vt === ":") {
          if (!(vj - 1 >= vi + 1 && stok(vj - 1).t === "id")) continue;
          var vbefore = vj - 2 >= vi ? sstr(vj - 2) : "";
          if (vbefore === "const" || vbefore === "let" || vbefore === "var" || vbefore === ",") {
            var vend = consumeType(vj + 1, sig.length, "var");
            for (var vq = vj; vq < vend; vq++) markDel(vq);
            vj = vend - 1;
          }
        }
      }
    }

    for (var ai = 0; ai < sig.length - 1; ai++) {
      if (sstr(ai) !== "as") continue;
      if (sstr(ai + 1) === "const") {
        markDel(ai); markDel(ai + 1); ai++; continue;
      }
      if (stok(ai + 1).t === "id" && /^[A-Z]/.test(sstr(ai + 1))) {
        var aprev = ai > 0 ? sstr(ai - 1) : "";
        if (aprev === "." || aprev === "import" || aprev === "export") continue;
        var aend = consumeType(ai + 1, sig.length, "as");
        if (aend > ai + 1) {
          for (var aq = ai; aq < aend; aq++) markDel(aq);
          ai = aend - 1;
        }
      }
    }

    for (var yi = 0; yi < sig.length; yi++) {
      var ys = sstr(yi);
      var yprev = yi > 0 ? sstr(yi - 1) : ";";
      var stmtStart = yprev === ";" || yprev === "{" || yprev === "}" || yprev === "export" || yprev === "declare";
      if (ys === "interface" && stok(yi + 1).t === "id" && stmtStart) {
        var yj = yi + 2;
        while (yj < sig.length && sstr(yj) !== "{") yj++;
        var ydepth = 0, yend = yj;
        for (; yend < sig.length; yend++) {
          if (sstr(yend) === "{") ydepth++;
          else if (sstr(yend) === "}") { ydepth--; if (ydepth === 0) { yend++; break; } }
        }
        for (var yq = yi; yq < yend; yq++) markDel(yq);
        yi = yend - 1;
      } else if (ys === "type" && stok(yi + 1).t === "id" && sstr(yi + 2) === "=" && stmtStart) {
        var yd2 = 0, ye2 = yi + 3;
        for (; ye2 < sig.length; ye2++) {
          var yt = sstr(ye2);
          if (yd2 === 0 && yt === ";") { ye2++; break; }
          if (yt === "(" || yt === "[" || yt === "{" || yt === "<") yd2++;
          else if (yt === ")" || yt === "]" || yt === "}" || yt === ">") yd2 = Math.max(0, yd2 - 1);
        }
        for (var yq2 = yi; yq2 < ye2; yq2++) markDel(yq2);
        yi = ye2 - 1;
      }
    }

    var out = "";
    for (var tix = 0; tix < toks.length; tix++) {
      if (!del[tix]) out += toks[tix].s;
    }
    return out;
  }
  globalThis.__stripTS = stripTypeScript;

  // --- readline / child_process / modules -----------------------------------
  var readlineShim = {
    createInterface: function () {
      var rl = makeEmitter();
      rl.setPrompt = function () {};
      rl.prompt = function () {};
      rl.close = function () {
        if (globalThis.__tfStdin === rl) {
          globalThis.__tfStdin = null;
          N.setStdinActive(false);
        }
      };
      globalThis.__tfStdin = rl;
      N.setStdinActive(true);
      return rl;
    },
  };
  globalThis.__tideforgePumpStdin = function () {
    var rl = globalThis.__tfStdin;
    if (!rl) { N.setStdinActive(false); return; }
    var line = N.readLine();
    if (line === null) {
      globalThis.__tfStdin = null;
      N.setStdinActive(false);
      rl.emit("close");
      return;
    }
    if (line.charAt(line.length - 1) === "\r") line = line.slice(0, -1);
    rl.emit("line", line);
  };

  var cpShim = {
    spawn: function (cmd, args, opts) {
      var child = makeEmitter();
      child.pid = 0;
      child.kill = function () { return false; };
      var argv = [];
      if (args) for (var i = 0; i < args.length; i++) argv.push(String(args[i]));
      var envPairs = [];
      var env = (opts && opts.env) || globalThis.process.env;
      var names = Object.keys(env);
      for (var k = 0; k < names.length; k++) {
        var name = names[k];
        var v = env[name];
        if (v !== undefined && v !== null) envPairs.push(name + "=" + String(v));
      }
      var pid = N.spawn(String(cmd), argv, envPairs, function (code) {
        if (code === -1) {
          child.emit("error", new Error("spawn failed: " + cmd));
          child.emit("close", 1);
        } else {
          child.emit("close", code);
        }
      });
      if (pid < 0) {
        Promise.resolve().then(function () {
          child.emit("error", new Error("spawn failed: " + cmd));
          child.emit("close", 1);
        });
      } else {
        child.pid = pid;
      }
      return child;
    },
  };

  var moduleShim = { stripTypeScriptTypes: stripTypeScript };
  var modules = {
    "node:fs": fsShim,
    "node:path": pathShim,
    "node:os": osShim,
    "node:crypto": cryptoShim,
    "node:zlib": zlibShim,
    "node:child_process": cpShim,
    "node:module": moduleShim,
    "node:readline": readlineShim,
  };
  globalThis.require = function (id) {
    if (Object.prototype.hasOwnProperty.call(modules, id)) return modules[id];
    throw new Error("Cannot find module '" + id + "'");
  };
  globalThis.module = { exports: {} };
  globalThis.exports = globalThis.module.exports;
})();
