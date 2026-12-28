import type { PluginDisposable } from "./contracts";
export declare const MAX_PLUGIN_TEXT_SORTER_SOURCE_BYTES: number;
export declare const MAX_PLUGIN_TEXT_SORTER_CAPTURE_BYTES: number;
export declare const MAX_PLUGIN_TEXT_SORTER_BLURBS = 1000;
export declare const MAX_PLUGIN_TEXT_SORTER_NOTES = 5000;
export declare const MAX_PLUGIN_TEXT_SORTER_FOLDERS = 2000;
export declare const MAX_PLUGIN_TEXT_SORTER_EXCERPT_BYTES: number;
export declare const MAX_PLUGIN_TEXT_SORTER_INDEX_BYTES: number;
export declare const MAX_PLUGIN_TEXT_SORTER_CATEGORIES = 256;
export declare const MAX_PLUGIN_TEXT_SORTER_SUBCATEGORIES = 256;
export declare const MAX_PLUGIN_TEXT_SORTER_TERMS = 8;
export interface PluginTextSorterRegistration {
    id: string;
    title: string;
    notePath: string;
}
export interface PluginTextSorterNote {
    path: string;
    title: string;
    excerpt: string;
}
export type PluginTextSorterEdit = {
    type: "capture";
    text: string;
} | {
    type: "assign";
    blurbId: string;
    category: string | null;
    subcategory: string | null;
} | {
    type: "remove";
    blurbId: string;
} | {
    type: "arrange";
};
export interface PluginTextSorterRequest {
    source: string;
    notes: PluginTextSorterNote[];
    folders: string[];
    edit: PluginTextSorterEdit | null;
}
export interface PluginTextSorterTarget {
    path: string;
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
    blurbs: PluginTextSorterBlurb[];
    categories: PluginTextSorterCategory[];
    notices: string[];
}
export interface PluginTextSorterProvider extends PluginTextSorterRegistration {
    sort: (request: PluginTextSorterRequest) => PluginTextSorterResult | Promise<PluginTextSorterResult>;
}
export interface PluginTextSorterCapability {
    register: (provider: PluginTextSorterProvider) => PluginDisposable;
}
export declare function isPluginTextSorterRegistration(value: unknown): value is PluginTextSorterRegistration;
export declare function isPluginTextSorterRequest(value: unknown): value is PluginTextSorterRequest;
export declare function isPluginTextSorterEdit(value: unknown): value is PluginTextSorterEdit;
export declare function isPluginTextSorterResult(value: unknown, request?: PluginTextSorterRequest): value is PluginTextSorterResult;
