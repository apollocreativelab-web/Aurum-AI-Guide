// GET /api/ping -> tiny no-store probe for signal RTT (session 08 item 0).
// No auth, no data: just proves the London function region is reachable fast.
export default function handler(req, res) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end('{"ok":true}');
}
