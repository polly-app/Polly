// CloudFront Function (viewer request) on /join/* and /pad/*: the redirects the Worker answered
// (server/src/http.ts `redirectFor` does the same locally). No Lambda, no origin.
//
//   /join/<code>          302 /office.html?join=<canonical code>
//   /pad/<code>.<secret>  302 /pad.html?p=<code>.<secret>
//   /pad/solo/<id>.<secret> 302 /pad.html?s=<id>.<secret>

var ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
var PAD = /^([0-9A-HJKMNP-TV-Z]{16})\.([0-9a-f]{32})$/;

function parseCode(input) {
  var s = input.trim().toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (s.length !== 16) return null;
  for (var i = 0; i < s.length; i++) if (ALPHABET.indexOf(s[i]) < 0) return null;
  return s;
}

function redirect(to) {
  return { statusCode: 302, statusDescription: "Found", headers: { location: { value: to }, "cache-control": { value: "no-store" } } };
}

function notFound(text) {
  return { statusCode: 404, statusDescription: "Not Found", headers: { "content-type": { value: "text/plain; charset=utf-8" } }, body: { encoding: "text", data: text } };
}

function decode(s) {
  try {
    return decodeURIComponent(s);
  } catch (e) {
    return "";
  }
}

function handler(event) {
  var uri = event.request.uri;
  var origin = "https://" + event.request.headers.host.value;
  var m = /^\/pad\/solo\/([^/]+)\/?$/.exec(uri);
  if (m) {
    var solo = decode(m[1]);
    return PAD.test(solo) ? redirect(origin + "/pad.html?s=" + solo) : notFound("That pad link doesn't look right.");
  }
  m = /^\/pad\/([^/]+)\/?$/.exec(uri);
  if (m) {
    var pad = decode(m[1]);
    return PAD.test(pad) ? redirect(origin + "/pad.html?p=" + pad) : notFound("That pad link doesn't look right.");
  }
  m = /^\/join\/([^/]+)\/?$/.exec(uri);
  if (m) {
    var code = parseCode(decode(m[1]));
    return code ? redirect(origin + "/office.html?join=" + code) : notFound("That invite code doesn't look right.");
  }
  return notFound("Not found");
}
