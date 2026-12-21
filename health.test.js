const request = require("supertest");
const { app, pool } = require("./index");

afterEach(() => {
  jest.restoreAllMocks();
});

describe("Health check", () => {
  test("returns ok when the database query succeeds", async () => {
    const querySpy = jest
      .spyOn(pool, "query")
      .mockResolvedValueOnce({ rows: [] });

    const response = await request(app).get("/health");

    expect(querySpy).toHaveBeenCalledWith("SELECT 1");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  test("returns unavailable when the database query fails", async () => {
    const querySpy = jest
      .spyOn(pool, "query")
      .mockRejectedValueOnce(new Error("internal database details"));

    const response = await request(app).get("/health");

    expect(querySpy).toHaveBeenCalledWith("SELECT 1");
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: "unavailable" });
    expect(JSON.stringify(response.body)).not.toContain(
      "internal database details",
    );
  });
});
