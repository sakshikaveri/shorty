const request = require("supertest");
const { app, pool, redis } = require("./index");

afterEach(() => {
  jest.restoreAllMocks();
});

describe("Health check", () => {
  test("returns ok when both database and Redis checks succeed", async () => {
    const querySpy = jest
      .spyOn(pool, "query")
      .mockResolvedValueOnce({ rows: [] });
    const redisPingSpy = jest
      .spyOn(redis, "ping")
      .mockResolvedValueOnce("PONG");

    const response = await request(app).get("/health");

    expect(querySpy).toHaveBeenCalledWith("SELECT 1");
    expect(redisPingSpy).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  test("returns unavailable when the database check fails", async () => {
    const querySpy = jest
      .spyOn(pool, "query")
      .mockRejectedValueOnce(new Error("internal PostgreSQL details"));
    const redisPingSpy = jest.spyOn(redis, "ping");

    const response = await request(app).get("/health");

    expect(querySpy).toHaveBeenCalledWith("SELECT 1");
    expect(redisPingSpy).not.toHaveBeenCalled();
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: "unavailable" });
    expect(JSON.stringify(response.body)).not.toContain(
      "internal PostgreSQL details",
    );
  });

  test("returns unavailable when the Redis check fails", async () => {
    const querySpy = jest
      .spyOn(pool, "query")
      .mockResolvedValueOnce({ rows: [] });
    const redisPingSpy = jest
      .spyOn(redis, "ping")
      .mockRejectedValueOnce(new Error("internal Redis details"));

    const response = await request(app).get("/health");

    expect(querySpy).toHaveBeenCalledWith("SELECT 1");
    expect(redisPingSpy).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: "unavailable" });
    expect(JSON.stringify(response.body)).not.toContain(
      "internal Redis details",
    );
  });
});
