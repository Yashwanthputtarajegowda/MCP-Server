import { z } from "zod";
import bigInt from "big-integer";
import { Api, safe, getClient, messageSummary } from "../lib.js";

// Telegram wants the poll question and each answer as TextWithEntities, and it
// expects the flags field to be filled in; with a plain string the serialiser
// fails with "Required object question of Poll is undefined".
function richText(text) {
  return new Api.TextWithEntities({ text, entities: [] });
}

export function register(server) {
  server.tool(
    "send_poll",
    "Send a poll or a quiz to a chat",
    {
      to: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      question: z.string().min(1).describe("Poll question"),
      options: z.array(z.string().min(1)).min(2).max(10).describe("Two to ten answers"),
      multiple_choice: z.boolean().default(false).describe("Allow more than one answer"),
      quiz: z.boolean().default(false).describe("Make it a quiz"),
      correct_option: z.number().int().min(0).default(0).describe("Index of the correct answer when quiz is true"),
    },
    safe(async ({ to, question, options, multiple_choice, quiz, correct_option }) => {
      const client = await getClient();
      const entity = await client.getEntity(to);

      // closed 0, publicVoters 1, multipleChoice 2, quiz 3
      const flags = 2 | (multiple_choice ? 4 : 0) | (quiz ? 8 : 0);

      const poll = new Api.Poll({
        id: bigInt(Date.now()),
        flags,
        publicVoters: true,
        multipleChoice: multiple_choice,
        quiz,
        question: richText(question),
        answers: options.map(
          (text, i) => new Api.PollAnswer({ text: richText(text), option: Buffer.from([i]) })
        ),
      });

      const media = new Api.InputMediaPoll({
        poll,
        ...(quiz ? { correctAnswers: [Buffer.from([correct_option])] } : {}),
      });

      const sent = await client.sendFile(entity, { file: media });
      return { ok: true, sent: messageSummary(sent) };
    })
  );
}
