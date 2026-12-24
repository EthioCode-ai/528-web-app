import { describe, expect, it, vi, beforeEach } from "vitest";
import { captureAttribution, getAttribution, getGa4ClientId, syncAttributionToUser, clearAttribution } from "../attribution";

function setUrl(search) {
  window.history.replaceState({}, "", search.startsWith("/") ? search : "/" + search);
}
function clearCookies() {
  document.cookie.split("; ").forEach((c) => {
    const name = c.split("=")[0];
    if (name) document.cookie = `${name}=; Max-Age=0; Path=/`;
  });
}

describe("ad attribution capture", () => {
  beforeEach(() => {
    clearCookies();
    localStorage.clear();
    sessionStorage.clear();
    setUrl("");
  });

  it("captures click IDs from every supported platform", () => {
    setUrl("?rdt_cid=3184742045291813272&ttclid=E.C.P_abc-123&oppref=op_ref.value&gclid=Cj0KCQ&wbraid=wb1&gbraid=gb1");
    expect(captureAttribution()).toEqual({
      redditClickId: "3184742045291813272", tiktokClickId: "E.C.P_abc-123", chatgptOppref: "op_ref.value",
      gclid: "Cj0KCQ", wbraid: "wb1", gbraid: "gb1",
    });
  });

  it("survives navigation to pages without parameters (landing -> register -> checkout)", () => {
    setUrl("?rdt_cid=111");
    captureAttribution();
    setUrl("/register");
    captureAttribution();
    setUrl("");
    expect(getAttribution().redditClickId).toBe("111");
  });

  it("survives losing the cookie (localStorage mirror) and a newer click replaces an older one", () => {
    setUrl("?rdt_cid=111");
    captureAttribution();
    clearCookies();
    expect(getAttribution().redditClickId).toBe("111");
    setUrl("?rdt_cid=222&ttclid=tt1");
    captureAttribution();
    expect(getAttribution()).toMatchObject({ redditClickId: "222", tiktokClickId: "tt1" });
  });

  it("rejects malformed or oversized identifiers", () => {
    setUrl("?rdt_cid=" + "a".repeat(600) + "&gclid=bad value<script>&ttclid=ok1");
    expect(captureAttribution()).toEqual({ tiktokClickId: "ok1" });
  });

  it("reads the GA4 client ID from the _ga cookie", () => {
    document.cookie = "_ga=GA1.1.123456789.1700000000; Path=/";
    expect(getGa4ClientId()).toBe("123456789.1700000000");
    expect(getAttribution().ga4ClientId).toBe("123456789.1700000000");
  });

  it("never stores personal data", () => {
    setUrl("?rdt_cid=111&email=a@b.com&utm_source=x");
    captureAttribution();
    expect(document.cookie + JSON.stringify(localStorage)).not.toMatch(/a@b\.com|utm_source/);
  });

  it("syncs to the backend once per change and swallows failures", async () => {
    setUrl("?rdt_cid=111");
    captureAttribution();
    const api = vi.fn().mockResolvedValue({ saved: true });
    expect(await syncAttributionToUser(api)).toBe(true);
    expect(api).toHaveBeenCalledWith("/attribution", expect.objectContaining({ method: "POST" }));
    expect(await syncAttributionToUser(api)).toBe(false);
    expect(api).toHaveBeenCalledTimes(1);
    sessionStorage.clear();
    expect(await syncAttributionToUser(vi.fn().mockRejectedValue(new Error("down")))).toBe(false);
  });

  it("stores nothing when Global Privacy Control is on, and clears anything stored earlier", () => {
    setUrl("?rdt_cid=111");
    captureAttribution();
    expect(getAttribution().redditClickId).toBe("111");
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true, configurable: true });
    setUrl("?rdt_cid=222");
    expect(captureAttribution()).toEqual({});
    expect(getAttribution()).toEqual({});
    expect(document.cookie).not.toContain("__528_attr");
    delete navigator.globalPrivacyControl;
  });

  it("when consent is required, nothing is stored until it is granted; withdrawing clears it", () => {
    window.__528_REQUIRE_CONSENT = true;
    setUrl("?rdt_cid=111");
    expect(captureAttribution()).toEqual({});
    localStorage.setItem("__528_consent", "granted");
    expect(captureAttribution().redditClickId).toBe("111");
    clearAttribution();
    localStorage.removeItem("__528_consent");
    expect(getAttribution()).toEqual({});
    expect(document.cookie).not.toContain("__528_attr");
    delete window.__528_REQUIRE_CONSENT;
  });

  it("does nothing when there is no attribution", async () => {
    const api = vi.fn();
    expect(await syncAttributionToUser(api)).toBe(false);
    expect(api).not.toHaveBeenCalled();
  });
});
