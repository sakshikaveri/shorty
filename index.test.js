const request = require("supertest");
const dbName = (process.env.DATABASE_URL || "").split("/").pop();
if (!dbName.endsWith("_test")) {
  throw new Error(
    `Refusing to run tests against non-test database: "${dbName}"`,
  );
}
const { app, pool, redis, init } = require("./index");

beforeAll(async () => {
  await init();
  await redis.connect();
  await redis.flushDb();
  await pool.query("TRUNCATE TABLE urls");
});

afterAll(async () => {
  await redis.quit().catch(() => {});
  await pool.end();
});

afterEach(async () => {
  await redis.flushDb();
  await pool.query("TRUNCATE TABLE urls");
});

describe("URL shortener", () => {
  test("rejects a missing url", async () => {
    const response = await request(app).post("/shorten").send({});

    expect(response.status).toBe(400);
  });

  test("rejects javascript: links", async () => {
    const response = await request(app)
      .post("/shorten")
      .send({ url: "javascript:alert('test')" });

    expect(response.status).toBe(400);
  });

  test("shortens a link and redirects to it", async () => {
    const longUrl = "https://example.com/a-long-page";
    const shortened = await request(app)
      .post("/shorten")
      .send({ url: longUrl });

    expect(shortened.status).toBe(200);

    const shortPath = new URL(shortened.body.short_url).pathname;
    const redirected = await request(app).get(shortPath);

    expect(redirected.status).toBe(302);
    expect(redirected.headers.location).toBe(longUrl);
  });

  test("returns 404 for an unknown code", async () => {
    const response = await request(app).get("/does-not-exist");

    expect(response.status).toBe(404);
  });
});
