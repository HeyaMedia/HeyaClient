import { failure, request } from "./client";
import type { AdminLibrary, Issue } from "./types";

// Older servers and bundled libraries can omit the processing counters.
export type LibraryProgress = AdminLibrary & {
  smb_url?: string | null;
  scan_processed?: number | null;
  scan_total?: number | null;
  processing_pending?: number;
  processing_failed?: number;
  processing_retrying?: number;
  publication_pending?: boolean;
};

export function progress(library: LibraryProgress) {
  const report = library.last_report as { moved?: number; restored?: number; skipped_names?: number; pending_probes?: number } | null;
  return {
    pending: library.processing_pending ?? 0,
    failed: library.processing_failed ?? 0,
    retrying: library.processing_retrying ?? 0,
    publishing: library.publication_pending ?? false,
    processed: library.scan_processed,
    total: library.scan_total,
    remote: !!library.smb_url,
    moved: report?.moved,
    restored: report?.restored,
    skipped: report?.skipped_names,
    probes: report?.pending_probes,
  };
}

export interface Maintenance {
  version: string | null;
  artwork: boolean;
  cast_members: boolean;
  ratings: boolean;
  missing_episodes: boolean;
}

export type ReviewAction = "reject" | "reopen" | "edit_title" | "reset_title" | "match" | "original" | "season" | "absolute";
export interface ReviewRow {
  id: string;
  kind: string;
  title: string;
  year: number | null;
  number: number | null;
  status: string;
  reason: string;
  state: string | null;
  enabled: boolean;
  has_lookup: boolean;
  version: string;
  entity_id: string | null;
  proposed: string | null;
  local_title: string | null;
  evidence: string;
  sidecars: string[];
  duplicates: string[];
  absolute_order: boolean;
  latest: string | null;
  occurred_at: string | null;
}
export interface ReviewPage {
  counts: { pending: number; matched: number; rejected: number; retryable: number; blocked: number; total: number } | null;
  rows: ReviewRow[];
}

const base = (id: string) => "/v1/admin/libraries/" + encodeURIComponent(id);
export const pageSize = 25;

// A server without the staged schema still supports the existing lookup list.
async function optional<T>(path: string): Promise<T | null> {
  try {
    return await request<T>("GET", path);
  } catch (e) {
    if (failure(e).kind === "missing") return null;
    throw e;
  }
}

export const maintenance = (id: string) => optional<Maintenance>(base(id) + "/maintenance");
export const saveMaintenance = (id: string, value: Maintenance) => request<void>("PUT", base(id) + "/maintenance", value);
export const issues = (id: string, scope: string, term: string, offset: number) =>
  request<Issue[]>("GET", base(id) + "/issues?scope=" + encodeURIComponent(scope) + "&q=" + encodeURIComponent(term) + "&offset=" + offset + "&limit=50");
export const review = (library: string, scope: string, offset: number) =>
  optional<ReviewPage>(base(library) + "/review?scope=" + encodeURIComponent(scope) + "&offset=" + offset + "&limit=" + pageSize);
export const decide = (library: string, item: ReviewRow, action: ReviewAction, value?: string) =>
  request<void>("POST", "/v1/admin/metadata/" + encodeURIComponent(item.id) + "/review", {
    library_id: library,
    version: item.version,
    action,
    title: action === "edit_title" ? value : undefined,
    entity_id: action === "match" ? value : undefined,
  });
