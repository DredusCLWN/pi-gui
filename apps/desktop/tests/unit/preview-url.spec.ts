import { expect, test } from "@playwright/test";
import { normalizePreviewUrl } from "../../contracts/preview-url";

test("preview URLs are restricted to localhost and safe schemes", () => {
  expect(normalizePreviewUrl("localhost:3000")).toBe("http://localhost:3000/");
  expect(normalizePreviewUrl("127.0.0.1:5173/app?x=1")).toBe("http://127.0.0.1:5173/app?x=1");
  expect(normalizePreviewUrl("http://[::1]:8080/")).toBe("http://[::1]:8080/");
  expect(normalizePreviewUrl("https://localhost/secure")).toBe("https://localhost/secure");
  expect(normalizePreviewUrl("https://example.com")).toBeUndefined();
  expect(normalizePreviewUrl("http://192.168.1.10:3000")).toBeUndefined();
  expect(normalizePreviewUrl("http://user:pass@localhost:3000")).toBeUndefined();
  expect(normalizePreviewUrl("file:///tmp/index.html")).toBeUndefined();
  expect(normalizePreviewUrl("javascript:alert(1)")).toBeUndefined();
  expect(normalizePreviewUrl("")).toBeUndefined();
});
