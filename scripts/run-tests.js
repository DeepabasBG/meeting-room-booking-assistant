import "dotenv/config";
import { BookingAgent } from "../src/agent.js";

const TEST_PROMPTS = [
  "Which rooms can hold 6 people with video call?",
  "I'm E101. Book Everest on 11 Jan 2027, 10:00–11:00, design review, 3 people.",
  "I'm E103. Book Nilgiri on 11 Jan 2027, 10:30–11:30, for 6 people.",
  "I'm E102. Book Everest on 11 Jan 2027, 3–4 PM, for 8 people."
];

async function runTests() {
  const agent = new BookingAgent();

  for (let i = 0; i < TEST_PROMPTS.length; i++) {
    const prompt = TEST_PROMPTS[i];
    console.log(`\n==================================================`);
    console.log(`TEST ${i + 1}: "${prompt}"`);
    console.log(`==================================================`);

    const result = await agent.run([{ role: "user", content: prompt }]);

    for (const step of result.trace) {
      console.log(
        `  [Step ${step.step}] ${step.tool}(${JSON.stringify(step.args)}) -> isError=${step.isError}`
      );
    }
    console.log(`\nAssistant Reply:\n${result.reply}`);
  }
}

runTests().catch(console.error);
