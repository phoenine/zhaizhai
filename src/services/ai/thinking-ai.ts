import type { AiModelConfig } from "../../types";
import { THINKING_FIELDS, type ThinkingCard } from "../../utils/thinking-card";
import { AiTransport, type ChatMessage } from "./ai-transport";

interface AnalogyResponse {
  analogies: unknown[];
}

interface ReviewResponse {
  review: unknown;
}

/**
 * 思考卡片的 AI 教练：苏格拉底式引导，不代写。
 * - recommendAnalogies：给候选类比（唯一允许「给答案」的环节，因为类比最难凭空想，用户从中选）。
 * - review：教练式点评，用提问指出盲区，不替读者改。
 */
export class ThinkingAi {
  private transport = new AiTransport();

  async recommendAnalogies(config: AiModelConfig, bookTitle: string, quote: string, card: ThinkingCard): Promise<string[]> {
    const payload = await this.transport.requestJson<AnalogyResponse>(config, [
      {
        role: "system",
        content: [
          "你是一位读书思考教练。读者正在为一段摘抄寻找「类比」（打比方），帮助自己把抽象的概念和熟悉的事物连接起来。",
          "基于书名、摘抄原文，以及读者已经写下的思考，给出 3 个候选类比。",
          "要求：每个类比一句话，具体、生活化、贴近读者熟悉的场景；三个类比彼此角度不同；不要抽象、不要说教、不要直接复述摘抄。",
          "只输出 JSON，不要输出 Markdown 或解释。"
        ].join("\n")
      },
      {
        role: "user",
        content: JSON.stringify({
          bookTitle,
          quote,
          thinking: buildThinkingContext(card),
          requiredJsonShape: { analogies: ["类比 1", "类比 2", "类比 3"] }
        })
      }
    ]);
    const list = payload.analogies
      .filter((item): item is string => typeof item === "string" && item.trim() !== "")
      .map((item) => item.trim());
    if (list.length === 0) {
      throw new Error("AI 没有返回有效的类比。");
    }
    return list.slice(0, 3);
  }

  async review(config: AiModelConfig, bookTitle: string, quote: string, card: ThinkingCard): Promise<string> {
    const payload = await this.transport.requestJson<ReviewResponse>(config, [
      {
        role: "system",
        content: [
          "你是一位苏格拉底式的读书思考教练。读者针对一段摘抄写下了六个思考（主题、初理解、讲给孩子、知识缺口、类比、最终解释）。",
          "你的任务是给「教练式点评」：用提问引导读者发现自己的盲区，而不是替读者改写内容。",
          "点评结构（用自然段落，不要编号列表标题）：",
          "1) 先肯定思考中清晰、有洞察的地方（一两句）。",
          "2) 再指出模糊、抽象、值得再深挖的地方，用 2-3 个具体的提问收尾，问题要针对读者写的内容，而不是泛泛而谈。",
          "语气温和、简洁，像一位耐心的教练，不要给答案。",
          "只输出 JSON，不要输出 Markdown。"
        ].join("\n")
      },
      {
        role: "user",
        content: JSON.stringify({
          bookTitle,
          quote,
          thinking: buildThinkingContext(card),
          requiredJsonShape: { review: "点评文字" }
        })
      }
    ]);
    const text = String(payload.review ?? "").trim();
    if (!text) {
      throw new Error("AI 没有返回点评内容。");
    }
    return text;
  }
}

function buildThinkingContext(card: ThinkingCard): string {
  const lines = THINKING_FIELDS
    .filter((field) => card[field.key].trim() !== "")
    .map((field) => `${field.label}（${field.title}）：${card[field.key].trim()}`);
  return lines.length > 0 ? lines.join("\n") : "（读者还没有写下任何思考）";
}
