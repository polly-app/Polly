// CloudFront Function (viewer request) on /parties/*: a socket for /parties/<kind>/<code> goes to
// the API Gateway WebSocket stage, which answers only at its root. The kind and code move into
// the query (`?kind=&code=`), where $connect reads them; the rest of the query stays.
//
// STAGE is filled in with the WebSocket stage's name when the stack is built.

var STAGE = "__STAGE__";

function handler(event) {
  var req = event.request;
  var m = /^\/parties\/([a-z-]+)\/([^/]+)\/?$/.exec(req.uri);
  if (!m) return { statusCode: 404, statusDescription: "Not Found" };
  req.uri = "/" + STAGE;
  req.querystring.kind = { value: m[1] };
  req.querystring.code = { value: m[2] };
  return req;
}
