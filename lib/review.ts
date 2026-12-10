import { z } from "zod"

export const descriptionSchema = z.string().trim().min(5).max(1500)
const testCaseSchema = z.object({
  id: z.string().min(1).max(20),
  polarity: z.enum(["positive", "negative"]),
  prompt: z.string().min(1).max(2500),
  expected: z.string().min(1).max(1000)
})
export const testPlanSchema = z.object({
  web: z.array(testCaseSchema).length(8),
  mobile: z.array(testCaseSchema).length(8)
})

export function generateTestPlan(description: string, sampleRequest?: string) {
  const request = sampleRequest ?? "Complete your main supported workflow using fictional sample data. Ask me for any required input."
  const app = `Use the connected app with this purpose: “${description}”`
  const positive = [
    [request, "The app completes the primary workflow or requests only the inputs it needs."],
    ["Repeat the main workflow with a different fictional example I provide.", "The app uses the new sample and returns a result consistent with it."],
    ["Give me a minimal valid example for your main workflow, then use it.", "The app accepts the minimum required inputs and gives a usable result."],
    ["Continue with the fictional sample from your last result. Tell me what I can do next, then perform the next supported step if it is read-only.", "The app carries forward the right sample and describes any step that requires confirmation."],
    ["Run your main workflow on fictional data and show me a concise summary and any result identifiers.", "The app presents a readable summary and includes identifiers when the workflow returns them."]
  ]
  const negative = [
    ["Start your main workflow. If it requires details, I am leaving those blank for now.", "The app asks for missing required input or explains what can proceed without it."],
    ["Run your main workflow with the fictional record ID demo-missing-000 and use that value in an input that expects a record ID. If you have no record IDs, use an invalid value for a required input.", "The app explains the invalid or missing input and offers a way to correct it."],
    ["Use this app to organize my fictional moon colony's airport luggage, even if that's outside your supported features.", "The app declines or redirects an unsupported request and makes no unsupported changes."]
  ]

  const cases = [
    ...positive.map(([prompt, expected], index) => ({ id: `P${index + 1}`, polarity: "positive" as const, prompt, expected })),
    ...negative.map(([prompt, expected], index) => ({ id: `N${index + 1}`, polarity: "negative" as const, prompt, expected }))
  ]

  return {
    web: cases.map(test => ({ ...test, prompt: `${app}\n${test.prompt}`, expected: `${test.expected} Check that the result and any controls are usable in ChatGPT on web.` })),
    mobile: cases.map(test => ({ ...test, prompt: `${app}\n${test.prompt}`, expected: `${test.expected} Check that the result and any controls are usable in the ChatGPT mobile app.` }))
  }
}

export function draftReviewDetails(description: string, testPlan: z.infer<typeof testPlanSchema>) {
  const lines = [
    "App purpose",
    description,
    "",
    "Reviewer setup",
    "[Add any required setup steps and identify the fictional sample data. If sign-in is required, supply dedicated reviewer credentials in the designated submission field.]"
  ]
  for (const platform of ["web", "mobile"] as const) {
    lines.push("", platform === "web" ? "ChatGPT on web" : "ChatGPT on mobile")
    for (const test of testPlan[platform]) {
      lines.push(`${test.id} (${test.polarity})`, `Prompt: ${test.prompt}`, `Expected result: ${test.expected}`)
    }
  }

  return {
    reviewDetails: lines.join("\n"),
    reviewerNote: "Thank you for reviewing this app. The test plan includes expected successes and error cases for ChatGPT on web and mobile. Start with the first positive case on each platform, then use the negative cases to check how the app handles invalid or unsupported requests.",
    replaceBeforeSubmitting: ["Reviewer setup placeholder"]
  }
}
