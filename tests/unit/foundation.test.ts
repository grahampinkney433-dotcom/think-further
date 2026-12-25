import { describe, expect, it } from "vitest";
import { accessFor, canRead, canTrack, canWrite } from "@/lib/access";
import { checkPassword, hashPassword, open, personHash, safeEqual, seal, sign, verifySigned } from "@/lib/crypto";
import { cleanUrl, domainOf, hostOf, isUnder } from "@/lib/domains";
import { addDays, isoDay, percent, plural } from "@/lib/format";
import { isPrivateIp, safeFetch } from "@/lib/net";
import { safeNext } from "@/lib/next";

describe("outside addresses", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "::",
    "fc00::1",
    "fd12::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "224.0.0.1",
    "255.255.255.255",
  ])("treats %s as private", (ip) => {
    expect(isPrivateIp(ip)).toBe(true);
  });
  it.each(["8.8.8.8", "172.32.0.1", "1.1.1.1", "2606:4700:4700::1111"])("treats %s as public", (ip) => {
    expect(isPrivateIp(ip)).toBe(false);
  });
  it.each(["http://127.0.0.1/", "http://[::1]/", "http://2130706433/", "http://0x7f.1/", "file:///etc/passwd", "ftp://example.com/", "http://localhost:5432/"])("refuses to fetch %s", async (url) => {
    await expect(safeFetch(url)).rejects.toThrow();
  });
});

describe("domains", () => {
  it("reads a domain from whatever people paste", () => {
    for (const v of ["example.com", "https://www.example.com/a?b=1", "  Example.COM  ", "http://example.com:8080"]) expect(domainOf(v)).toBe("example.com");
    expect(hostOf("not a site")).toBeNull();
  });
  it("matches subdomains but not lookalikes", () => {
    expect(isUnder("shop.example.com", "example.com")).toBe(true);
    expect(isUnder("badexample.com", "example.com")).toBe(false);
  });
  it("drops tracking so the same page counts once", () => {
    expect(cleanUrl("https://example.com/a?utm_source=chatgpt.com#top")).toBe(cleanUrl("https://example.com/a"));
  });
});

describe("secrets", () => {
  it("seals, opens and notices tampering", () => {
    const sealed = seal("token");
    expect(sealed).not.toContain("token");
    expect(seal("token")).not.toBe(sealed);
    expect(open(sealed)).toBe("token");
    const at = sealed.length - 6;
    expect(() => open(sealed.slice(0, at) + (sealed[at] === "A" ? "B" : "A") + sealed.slice(at + 1))).toThrow();
  });
  it("checks passwords and signatures", () => {
    const stored = hashPassword("hunter2hunter2");
    expect(checkPassword("hunter2hunter2", stored)).toBe(true);
    expect(checkPassword("hunter3hunter3", stored)).toBe(false);
    expect(safeEqual("a", "ab")).toBe(false);
    const value = sign({ a: 1 }, 60);
    expect(verifySigned<{ a: number }>(value)?.a).toBe(1);
    expect(verifySigned(`${value}x`)).toBeNull();
    expect(verifySigned(sign({ a: 1 }, -1))).toBeNull();
  });
  it("hashes a person differently in each project", () => {
    expect(personHash("a", "Me@Example.com ")).toBe(personHash("a", "me@example.com"));
    expect(personHash("a", "me@example.com")).not.toBe(personHash("b", "me@example.com"));
  });
});

it("only follows links inside the app", () => {
  for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "/a\r\nx: y", "", null]) expect(safeNext(bad)).toBe("/start");
  expect(safeNext("/p/1?x=2")).toBe("/p/1?x=2");
});

it("locks a workspace with no plan", () => {
  const a = accessFor(null);
  expect([a.level, canTrack(a), canWrite(a), canRead(a)]).toEqual(["locked", false, false, false]);
});

it("formats without inventing numbers", () => {
  expect(percent(null)).toBe("No data");
  expect(percent(0)).toBe("0%");
  expect(plural(1, "prompt")).toBe("1 prompt");
  expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  expect(isoDay("2026-12-25T23:59:59Z")).toBe("2026-12-25");
});
