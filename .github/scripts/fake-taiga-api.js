// Stands in for taiga-back for the smoke test: project 1 exists and any Bearer token may view
// it, every other project id returns 404, matching HasProjectPerm('view_project').
require("http")
  .createServer((req, res) => {
    const ok = req.url === "/api/v1/projects/1" && (req.headers.authorization || "").startsWith("Bearer ");
    res.writeHead(ok ? 200 : 404).end();
  })
  .listen(process.env.PORT || 8000);
