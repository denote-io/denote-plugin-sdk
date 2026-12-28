import { describe, expect, it } from "vitest";
import {
  isPluginTextSorterEdit,
  isPluginTextSorterRegistration,
  isPluginTextSorterRequest,
  isPluginTextSorterResult,
  MAX_PLUGIN_TEXT_SORTER_CAPTURE_BYTES,
  type PluginTextSorterRequest,
  type PluginTextSorterResult,
} from "./textSorter";

const request: PluginTextSorterRequest = {
  source: "Pay the invoice",
  notes: [{ path: "Finance/Bills.md", title: "Bills", excerpt: "invoice" }],
  folders: ["Finance"],
  edit: null,
};
const result: PluginTextSorterResult = {
  source: request.source,
  blurbs: [{
    id: "a1", text: "Pay the invoice", category: "Finance", subcategory: "Bills",
    assigned: false, terms: ["invoice"], target: { path: "Finance/Bills.md", create: false },
  }],
  categories: [{ name: "Finance", subcategories: ["Bills"] }],
  notices: [],
};
const withTarget = (path: string, create: boolean): PluginTextSorterResult => ({
  ...result,
  blurbs: [{ ...result.blurbs[0], target: { path, create } }],
});

describe("text sorter contract", () => {
  it("accepts only a Markdown note inside the vault as the inbox", () => {
    const registration = { id: "denote.example.sorter", title: "Sorter" };
    expect(isPluginTextSorterRegistration({ ...registration, notePath: "Notes/Inbox.md" })).toBe(true);
    for (const notePath of ["", "Inbox.txt", "../Inbox.md", "/Inbox.md", ".denote/Inbox.md"]) {
      expect(isPluginTextSorterRegistration({ ...registration, notePath })).toBe(false);
    }
  });

  it("bounds captures and rejects malformed edits", () => {
    expect(isPluginTextSorterEdit({ type: "capture", text: "note" })).toBe(true);
    expect(isPluginTextSorterEdit({ type: "capture", text: " \n" })).toBe(false);
    expect(isPluginTextSorterEdit({
      type: "capture", text: "x".repeat(MAX_PLUGIN_TEXT_SORTER_CAPTURE_BYTES + 1),
    })).toBe(false);
    expect(isPluginTextSorterEdit({
      type: "assign", blurbId: "a1", category: null, subcategory: "Bills",
    })).toBe(false);
    expect(isPluginTextSorterEdit({ type: "erase" })).toBe(false);
  });

  it("rejects duplicate notes and paths outside the vault", () => {
    expect(isPluginTextSorterRequest(request)).toBe(true);
    expect(isPluginTextSorterRequest({ ...request, notes: [...request.notes, ...request.notes] })).toBe(false);
    expect(isPluginTextSorterRequest({ ...request, folders: ["../Other"] })).toBe(false);
  });

  it("refuses a changed source when no edit was requested", () => {
    expect(isPluginTextSorterResult(result, request)).toBe(true);
    expect(isPluginTextSorterResult({ ...result, source: "" }, request)).toBe(false);
    expect(isPluginTextSorterResult({ ...result, source: "" }, { ...request, edit: { type: "arrange" } })).toBe(true);
  });

  it("limits filing to known notes and existing folders", () => {
    expect(isPluginTextSorterResult(withTarget("Finance/New.md", true), request)).toBe(true);
    expect(isPluginTextSorterResult(withTarget("Finance/New.md", false), request)).toBe(false);
    expect(isPluginTextSorterResult(withTarget("Finance/Bills.md", true), request)).toBe(false);
    expect(isPluginTextSorterResult(withTarget("Unknown/New.md", true), request)).toBe(false);
  });
});
