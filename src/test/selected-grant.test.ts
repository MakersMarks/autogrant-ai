import { beforeEach, describe, expect, it } from "vitest";
import { clearSelectedGrant, loadSelectedGrant, saveSelectedGrant } from "@/lib/selected-grant";

const grant = { id: "awesome-foundation-microgrant", title: "Awesome Foundation" };

describe("selected grant persistence", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("restores the grant a founder was working on after a reload", () => {
    saveSelectedGrant("user-1", grant);
    expect(loadSelectedGrant("user-1")).toEqual(grant);
  });

  it("keeps one account's selection out of another account", () => {
    saveSelectedGrant("user-1", grant);
    expect(loadSelectedGrant("user-2")).toBeNull();
  });

  it("clears the selection when the proposal is closed", () => {
    saveSelectedGrant("user-1", grant);
    clearSelectedGrant("user-1");
    expect(loadSelectedGrant("user-1")).toBeNull();
  });

  it("ignores corrupt saved data instead of breaking the workspace", () => {
    window.sessionStorage.setItem("autogrant:selected-grant:user-1", "{not json");
    expect(loadSelectedGrant("user-1")).toBeNull();
  });

  it("does nothing without a signed-in user", () => {
    saveSelectedGrant(undefined, grant);
    expect(loadSelectedGrant(undefined)).toBeNull();
  });
});
