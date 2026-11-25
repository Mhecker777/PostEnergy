import { apiClient } from "@/api/client";
import type { ScreenContext } from "@/types/auth";

export interface AiChatHistoryItem {
  role: "user" | "assistant";
  content: string;
}

export interface AiChatRequestPayload {
  message: string;
  history: AiChatHistoryItem[];
  screen_context: ScreenContext;
}

export interface AiChatResponse {
  answer_md: string;
  context_label: string;
  sources: string[];
  quick_prompts: string[];
  mode: "llm" | "fallback";
}

export async function sendAiChatMessage(
  payload: AiChatRequestPayload,
): Promise<AiChatResponse> {
  return apiClient.post<AiChatResponse>("/ai/chat", payload);
}
