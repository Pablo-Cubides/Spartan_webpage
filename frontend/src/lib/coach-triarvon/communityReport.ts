import { COACHES, type CoachType } from "./config/coaches.config";

/**
 * Informe de comunidad del coach (F3/A2): solo cifras agregadas por tipo de coach.
 * No lee ni descifra mensajes, no incluye ids de usuario y no se envía a ningún servicio externo (antes mandaba los
 * 50 primeros caracteres de hasta 10 mensajes por conversación a OpenAI).
 */
export interface ConversationStats {
  coachType: string;
  messageCount: number;
  userId: number | string;
}

export function buildCommunityReport(
  conversations: ConversationStats[],
  generatedAt = new Date(),
): string {
  const users = new Set(conversations.map((c) => String(c.userId)));
  const totalMessages = conversations.reduce(
    (sum, c) => sum + c.messageCount,
    0,
  );

  const byCoach = new Map<
    string,
    { conversations: number; users: Set<string>; messages: number }
  >();
  for (const c of conversations) {
    const row = byCoach.get(c.coachType) ?? {
      conversations: 0,
      users: new Set<string>(),
      messages: 0,
    };
    row.conversations += 1;
    row.users.add(String(c.userId));
    row.messages += c.messageCount;
    byCoach.set(c.coachType, row);
  }

  const rows = [...byCoach.entries()]
    .sort((a, b) => b[1].messages - a[1].messages)
    .map(([coachType, row]) => {
      const name = COACHES[coachType as CoachType]?.name ?? coachType;
      const average = row.conversations
        ? (row.messages / row.conversations).toFixed(1)
        : "0";
      return `- ${name}: ${row.users.size} usuarios, ${row.conversations} conversaciones, ${row.messages} mensajes (media ${average} por conversación)`;
    });

  return [
    `Informe de uso del coach — ${generatedAt.toISOString().slice(0, 10)}`,
    "",
    `Usuarios: ${users.size}. Conversaciones: ${conversations.length}. Mensajes: ${totalMessages}.`,
    "",
    "Por coach (de más a menos mensajes):",
    ...rows,
    "",
    "Solo cifras agregadas: el informe no lee el texto de los mensajes.",
  ].join("\n");
}
