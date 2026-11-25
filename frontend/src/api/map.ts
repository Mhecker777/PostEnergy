import { apiClient } from "@/api/client";
import type { MapOfficesResponse, MapQueryParams } from "@/types/map";

export async function fetchMapOffices(
  params: MapQueryParams = {},
): Promise<MapOfficesResponse> {
  const search = new URLSearchParams();
  if (params.region_id !== undefined && params.region_id !== null) {
    search.set("region_id", String(params.region_id));
  }
  if (params.office_type_code) {
    search.set("office_type_code", params.office_type_code);
  }
  if (params.resource_type) {
    search.set("resource_type", params.resource_type);
  }
  if (params.only_problems) {
    search.set("only_problems", "true");
  }
  if (params.period_year !== undefined) {
    search.set("period_year", String(params.period_year));
  }
  if (params.period_month !== undefined) {
    search.set("period_month", String(params.period_month));
  }

  const query = search.toString();
  return apiClient.get<MapOfficesResponse>(
    query ? `/map/offices?${query}` : "/map/offices",
  );
}
