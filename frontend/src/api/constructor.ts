import { apiClient } from "@/api/client";
import type {
  CustomFieldDefOut,
  DictionaryOut,
  EntityType,
} from "@/types/domain";

export async function fetchCustomFields(
  entityType?: EntityType,
): Promise<CustomFieldDefOut[]> {
  const query = entityType ? `?entity_type=${entityType}` : "";
  return apiClient.get<CustomFieldDefOut[]>(`/constructor/fields${query}`);
}

export async function fetchDictionaries(): Promise<DictionaryOut[]> {
  return apiClient.get<DictionaryOut[]>("/constructor/dictionaries");
}
