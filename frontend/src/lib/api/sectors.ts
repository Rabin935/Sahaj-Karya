import { apiFetch } from "./client";
import type { Sector } from "./types";

export function listSectors() {
  return apiFetch<Sector[]>("/api/sectors");
}

export function createSector(input: { name: string; headManagerId?: string | null }) {
  return apiFetch<Sector>("/api/sectors", { method: "POST", body: JSON.stringify(input) });
}

export function updateSector(id: string, input: { name?: string; headManagerId?: string | null }) {
  return apiFetch<Sector>(`/api/sectors/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}
