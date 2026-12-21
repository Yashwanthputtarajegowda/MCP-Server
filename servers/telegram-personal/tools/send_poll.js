import { z } from "zod";
import bigInt from "big-integer";
import { Api, safe, getClient, messageSummary } from "../lib.js";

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
      const poll = new Api.Poll({
        id: bigInt(Date.now()),
        question,
        answers: options.map((text, i) => new Api.PollAnswer({
          text,
          option: Buffer.from([i]),
        })),
        publicVoters: true,
        multipleChoice: multiple_choice,
        quiz,
      });
      const sent = await client.sendFile(entity, {
        file: new Api.InputMediaPoll({ poll, correctAnswers: quiz ? [Buffer.from([correct_option])] : undefined }),
      });
      return { ok: true, sent: messageSummary(sent) };
    })
  );
}
