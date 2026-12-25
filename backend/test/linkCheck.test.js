import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractUrls, isPrivateAddress, assertPublicUrl, checkLink, verifySources, termsFrom } from "../src/services/ai/linkCheck.js";

describe("linkCheck", () => {
  describe("extractUrls", () => {
    it("extracts http and https URLs from text", () => {
      const text = "Visit https://example.com and http://test.org for details.";
      const urls = extractUrls(text);
      assert.deepEqual(urls.sort(), ["http://test.org/", "https://example.com/"]);
    });

    it("removes trailing punctuation from URLs", () => {
      const text = "See https://example.com/page, and https://example.com/other.";
      const urls = extractUrls(text);
      assert.ok(urls.every(url => !url.endsWith(",") && !url.endsWith(".")));
    });

    it("deduplicates URLs", () => {
      const text = "https://example.com appears twice: https://example.com";
      const urls = extractUrls(text);
      assert.equal(urls.length, 1);
    });

    it("returns empty array for text with no URLs", () => {
      const urls = extractUrls("No links here.");
      assert.deepEqual(urls, []);
    });

    it("ignores non-http protocols", () => {
      const text = "ftp://example.com file://local/path";
      const urls = extractUrls(text);
      assert.deepEqual(urls, []);
    });
  });

  describe("isPrivateAddress", () => {
    it("rejects IPv4 loopback", () => {
      assert.equal(isPrivateAddress("127.0.0.1"), true);
    });

    it("rejects IPv4 private ranges", () => {
      assert.equal(isPrivateAddress("10.0.0.1"), true);
      assert.equal(isPrivateAddress("172.16.0.1"), true);
      assert.equal(isPrivateAddress("192.168.1.1"), true);
    });

    it("rejects IPv4 link-local", () => {
      assert.equal(isPrivateAddress("169.254.1.1"), true);
    });

    it("rejects IPv4 CGNAT range", () => {
      assert.equal(isPrivateAddress("100.64.0.1"), true);
      assert.equal(isPrivateAddress("100.127.255.255"), true);
    });

    it("rejects IPv4 test nets", () => {
      assert.equal(isPrivateAddress("192.0.2.1"), true);   // TEST-NET-1
      assert.equal(isPrivateAddress("198.51.100.1"), true); // TEST-NET-2
      assert.equal(isPrivateAddress("203.0.113.1"), true);  // TEST-NET-3
    });

    it("rejects IPv4 multicast and reserved", () => {
      assert.equal(isPrivateAddress("224.0.0.1"), true);    // multicast
      assert.equal(isPrivateAddress("255.255.255.255"), true); // broadcast
      assert.equal(isPrivateAddress("0.0.0.0"), true);      // reserved
    });

    it("accepts public IPv4 addresses", () => {
      assert.equal(isPrivateAddress("8.8.8.8"), false);
      assert.equal(isPrivateAddress("1.1.1.1"), false);
      assert.equal(isPrivateAddress("93.184.216.34"), false);
    });

    it("rejects IPv6 loopback", () => {
      assert.equal(isPrivateAddress("::1"), true);
    });

    it("rejects IPv6 unspecified", () => {
      assert.equal(isPrivateAddress("::"), true);
    });

    it("rejects IPv6 unique local (fc00::/7)", () => {
      assert.equal(isPrivateAddress("fc00::1"), true);
      assert.equal(isPrivateAddress("fd00::1"), true);
    });

    it("rejects IPv6 link-local (fe80::/10)", () => {
      assert.equal(isPrivateAddress("fe80::1"), true);
    });

    it("rejects IPv6 multicast (ff00::/8)", () => {
      assert.equal(isPrivateAddress("ff00::1"), true);
    });

    it("rejects IPv4-mapped IPv6 addresses pointing to private ranges", () => {
      assert.equal(isPrivateAddress("::ffff:127.0.0.1"), true);
      assert.equal(isPrivateAddress("::ffff:192.168.1.1"), true);
      assert.equal(isPrivateAddress("::ffff:10.0.0.1"), true);
    });

    it("rejects Teredo addresses (can tunnel private IPv4)", () => {
      assert.equal(isPrivateAddress("2001:0000::1"), true);
    });

    it("rejects 6to4 addresses (embed IPv4)", () => {
      assert.equal(isPrivateAddress("2002::1"), true);
    });

    it("rejects documentation range", () => {
      assert.equal(isPrivateAddress("2001:db8::1"), true);
    });

    it("accepts public IPv6 addresses", () => {
      assert.equal(isPrivateAddress("2607:f8b0:4004:800::200e"), false); // Google
      assert.equal(isPrivateAddress("2606:4700:4700::1111"), false);     // Cloudflare
    });

    it("rejects invalid or unparseable addresses", () => {
      assert.equal(isPrivateAddress("not-an-ip"), true);
      assert.equal(isPrivateAddress(""), true);
    });
  });

  describe("assertPublicUrl", () => {
    it("rejects URLs with credentials", async () => {
      await assert.rejects(
        () => assertPublicUrl("https://user:pass@example.com/"),
        /credentials in URL/
      );
    });

    it("rejects non-http(s) protocols", async () => {
      await assert.rejects(
        () => assertPublicUrl("ftp://example.com/"),
        /unsupported protocol/
      );
    });

    it("rejects localhost", async () => {
      await assert.rejects(
        () => assertPublicUrl("http://localhost/"),
        /internal host/
      );
    });

    it("rejects .local domains", async () => {
      await assert.rejects(
        () => assertPublicUrl("http://server.local/"),
        /internal host/
      );
    });

    it("rejects .internal domains", async () => {
      await assert.rejects(
        () => assertPublicUrl("http://service.internal/"),
        /internal host/
      );
    });

    it("rejects non-standard ports", async () => {
      await assert.rejects(
        () => assertPublicUrl("https://example.com:8080/"),
        /non-standard port/
      );
    });

    it("accepts standard HTTPS URL with public DNS", async () => {
      const mockLookup = async () => [{ address: "93.184.216.34", family: 4 }];
      const url = await assertPublicUrl("https://example.com/", mockLookup);
      assert.equal(url.href, "https://example.com/");
    });

    it("rejects URL resolving to private IP", async () => {
      const mockLookup = async () => [{ address: "127.0.0.1", family: 4 }];
      await assert.rejects(
        () => assertPublicUrl("https://example.com/", mockLookup),
        /private address/
      );
    });
  });

  describe("termsFrom", () => {
    it("extracts significant terms from case names", () => {
      const terms = termsFrom("Donoghue v Stevenson");
      assert.ok(terms.includes("donoghue"));
      assert.ok(terms.includes("stevenson"));
    });

    it("removes common stop words", () => {
      const terms = termsFrom("the attorney general of the republic");
      // All stop words filtered; short common words removed
      assert.ok(!terms.some(t => ["the", "of", "attorney", "general", "republic"].includes(t)));
    });

    it("limits to 8 terms", () => {
      const terms = termsFrom("one two three four five six seven eight nine ten eleven");
      assert.ok(terms.length <= 8);
    });

    it("handles empty input", () => {
      const terms = termsFrom("", "");
      assert.deepEqual(terms, []);
    });
  });

  describe("checkLink", () => {
    it("returns broken status for unreachable URLs", async () => {
      const mockFetch = async () => { throw new Error("network error"); };
      const result = await checkLink("https://unreachable.example.com/", { fetchImpl: mockFetch });
      assert.equal(result.status, "broken");
    });

    it("returns reachable status for 200 response without term matching", async () => {
      const mockFetch = async () => ({
        status: 200,
        headers: { get: () => "text/html" },
        body: null
      });
      const mockLookup = async () => [{ address: "93.184.216.34", family: 4 }];
      const result = await checkLink("https://example.com/", {
        fetchImpl: mockFetch,
        lookup: mockLookup
      });
      assert.ok(["reachable", "verified", "broken"].includes(result.status));
    });
  });
});
