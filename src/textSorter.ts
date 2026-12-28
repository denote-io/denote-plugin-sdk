import type { PluginDisposable } from "./contracts";
import { isCalendarFolder, isCalendarNotePath } from "./calendar";

export const MAX_PLUGIN_TEXT_SORTER_SOURCE_BYTES = 1024 * 1024;
export const MAX_PLUGIN_TEXT_SORTER_CAPTURE_BYTES = 64 * 1024;
export const MAX_PLUGIN_TEXT_SORTER_BLURBS = 1_000;
export const MAX_PLUGIN_TEXT_SORTER_NOTES = 5_000;
export const MAX_PLUGIN_TEXT_SORTER_FOLDERS = 2_000;
export const MAX_PLUGIN_TEXT_SORTER_EXCERPT_BYTES = 4 * 1024;
export const MAX_PLUGIN_TEXT_SORTER_INDEX_BYTES = 2 * 1024 * 1024;
export const MAX_PLUGIN_TEXT_SORTER_CATEGORIES = 256;
export const MAX_PLUGIN_TEXT_SORTER_SUBCATEGORIES = 256;
export const MAX_PLUGIN_TEXT_SORTER_TERMS = 8;

export interface PluginTextSorterRegistration {
  id: string;
  title: string;
  /** Vault-relative Markdown note that collects the captured text. */
  notePath: string;
}

export interface PluginTextSorterNote {
  path: string;
  title: string;
  /** The start of the note, without frontmatter. */
  excerpt: string;
}

export type PluginTextSorterEdit =
  | { type: "capture"; text: string }
  /** A null category returns the blurb to automatic sorting. */
  | {
      type: "assign";
      blurbId: string;
      category: string | null;
      subcategory: string | null;
    }
  | { type: "remove"; blurbId: string }
  | { type: "arrange" };

export interface PluginTextSorterRequest {
  source: string;
  notes: PluginTextSorterNote[];
  folders: string[];
  /** Without an edit the provider must return the source unchanged. */
  edit: PluginTextSorterEdit | null;
}

/** Where the host may file a blurb after an explicit user action. */
export interface PluginTextSorterTarget {
  path: string;
  /** True for a new note in an existing folder, false for an existing note. */
  create: boolean;
}

export interface PluginTextSorterBlurb {
  id: string;
  text: string;
  category: string | null;
  subcategory: string | null;
  assigned: boolean;
  terms: string[];
  target: PluginTextSorterTarget | null;
}

export interface PluginTextSorterCategory {
  name: string;
  subcategories: string[];
}

export interface PluginTextSorterResult {
  source: string;
  /** In display order: grouped by category, similar blurbs next to each other. */
  blurbs: PluginTextSorterBlurb[];
  categories: PluginTextSorterCategory[];
  notices: string[];
}

export interface PluginTextSorterProvider extends PluginTextSorterRegistration {
  sort: (
    request: PluginTextSorterRequest,
  ) => PluginTextSorterResult | Promise<PluginTextSorterResult>;
}

export interface PluginTextSorterCapability {
  register: (provider: PluginTextSorterProvider) => PluginDisposable;
}

const UNSAFE_LABEL =
  /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
const BLURB_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function isPluginTextSorterRegistration(
  value: unknown,
): value is PluginTextSorterRegistration {
  return (
    isRecord(value) &&
    safeLabel(value.id, 160) &&
    safeLabel(value.title, 160) &&
    isCalendarNotePath(value.notePath)
  );
}

export function isPluginTextSorterRequest(
  value: unknown,
): value is PluginTextSorterRequest {
  if (
    !isRecord(value) ||
    !textWithin(value.source, MAX_PLUGIN_TEXT_SORTER_SOURCE_BYTES) ||
    !Array.isArray(value.notes) ||
    value.notes.length > MAX_PLUGIN_TEXT_SORTER_NOTES ||
    !Array.isArray(value.folders) ||
    value.folders.length > MAX_PLUGIN_TEXT_SORTER_FOLDERS ||
    !value.folders.every((folder) => folder !== "" && isCalendarFolder(folder)) ||
    !(value.edit === null || isPluginTextSorterEdit(value.edit))
  ) {
    return false;
  }
  let bytes = 0;
  const paths = new Set<string>();
  for (const note of value.notes) {
    if (
      !isRecord(note) ||
      !isCalendarNotePath(note.path) ||
      paths.has(note.path) ||
      !safeLabel(note.title, 200) ||
      !textWithin(note.excerpt, MAX_PLUGIN_TEXT_SORTER_EXCERPT_BYTES)
    ) {
      return false;
    }
    paths.add(note.path);
    bytes += stringBytes(note.excerpt);
  }
  return bytes <= MAX_PLUGIN_TEXT_SORTER_INDEX_BYTES;
}

export function isPluginTextSorterEdit(
  value: unknown,
): value is PluginTextSorterEdit {
  if (!isRecord(value)) return false;
  switch (value.type) {
    case "capture":
      return (
        textWithin(value.text, MAX_PLUGIN_TEXT_SORTER_CAPTURE_BYTES) &&
        value.text.trim() !== ""
      );
    case "assign":
      return (
        isBlurbId(value.blurbId) &&
        optionalLabel(value.category) &&
        optionalLabel(value.subcategory) &&
        (value.category !== null || value.subcategory === null)
      );
    case "remove":
      return isBlurbId(value.blurbId);
    case "arrange":
      return true;
    default:
      return false;
  }
}

/** Also checks the result against the request it answers. */
export function isPluginTextSorterResult(
  value: unknown,
  request?: PluginTextSorterRequest,
): value is PluginTextSorterResult {
  if (
    !isRecord(value) ||
    !textWithin(value.source, MAX_PLUGIN_TEXT_SORTER_SOURCE_BYTES) ||
    !Array.isArray(value.blurbs) ||
    value.blurbs.length > MAX_PLUGIN_TEXT_SORTER_BLURBS ||
    !Array.isArray(value.categories) ||
    value.categories.length > MAX_PLUGIN_TEXT_SORTER_CATEGORIES ||
    !value.categories.every(isCategory) ||
    !Array.isArray(value.notices) ||
    value.notices.length > 16 ||
    !value.notices.every((notice) => safeLabel(notice, 512)) ||
    (request?.edit === null && value.source !== request.source)
  ) {
    return false;
  }
  const notes = request && new Set(request.notes.map((note) => note.path));
  const folders = request && new Set(request.folders);
  const ids = new Set<string>();
  let bytes = 0;
  for (const blurb of value.blurbs) {
    if (!isBlurb(blurb) || ids.has(blurb.id)) return false;
    ids.add(blurb.id);
    bytes += stringBytes(blurb.text);
    if (blurb.target && notes && folders) {
      const folder = blurb.target.path.split("/").slice(0, -1).join("/");
      if (
        blurb.target.create
          ? notes.has(blurb.target.path) || !folders.has(folder)
          : !notes.has(blurb.target.path)
      ) {
        return false;
      }
    }
  }
  return bytes <= MAX_PLUGIN_TEXT_SORTER_SOURCE_BYTES;
}

function isBlurb(value: unknown): value is PluginTextSorterBlurb {
  return (
    isRecord(value) &&
    isBlurbId(value.id) &&
    textWithin(value.text, MAX_PLUGIN_TEXT_SORTER_SOURCE_BYTES) &&
    optionalLabel(value.category) &&
    optionalLabel(value.subcategory) &&
    (value.category !== null || value.subcategory === null) &&
    typeof value.assigned === "boolean" &&
    Array.isArray(value.terms) &&
    value.terms.length <= MAX_PLUGIN_TEXT_SORTER_TERMS &&
    value.terms.every((term) => safeLabel(term, 80)) &&
    (value.target === null ||
      (isRecord(value.target) &&
        isCalendarNotePath(value.target.path) &&
        typeof value.target.create === "boolean"))
  );
}

function isCategory(value: unknown): value is PluginTextSorterCategory {
  return (
    isRecord(value) &&
    safeLabel(value.name, 255) &&
    Array.isArray(value.subcategories) &&
    value.subcategories.length <= MAX_PLUGIN_TEXT_SORTER_SUBCATEGORIES &&
    value.subcategories.every((name) => safeLabel(name, 1024))
  );
}

function isBlurbId(value: unknown): value is string {
  return typeof value === "string" && BLURB_ID.test(value);
}

function optionalLabel(value: unknown): value is string | null {
  return value === null || safeLabel(value, 1024);
}

function safeLabel(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    value.length <= maxLength &&
    !UNSAFE_LABEL.test(value)
  );
}

function textWithin(value: unknown, maxBytes: number): value is string {
  return (
    typeof value === "string" &&
    value.length <= maxBytes &&
    stringBytes(value) <= maxBytes
  );
}

function stringBytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
