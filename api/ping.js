// GET /api/ping -> 204 no-store probe for signal RTT (session 08 item 0).
export default function handler(req, res) {
  res.statusCode = 204;
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}
