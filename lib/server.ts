import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { checkToolNames } from "./names"
import { descriptionSchema, draftReviewDetails, generateTestPlan, testPlanSchema } from "./review"

const statusSchema = z.enum(["pass", "fail"])
const reviewerAnswers = z.object({
  dedicatedAccount: z.boolean().describe("Is the account dedicated to review?"),
  mfaOffForReviewerOnly: z.boolean().describe("Is MFA off for this review account only, with other accounts unaffected?"),
  sampleDataLoaded: z.boolean().describe("Is fictional sample data loaded and visible to the review account?"),
  separateLogin: z.boolean().describe("Does the review account have a separate login from your own email?")
})

const reviewerChecks = {
  dedicatedAccount: ["Dedicated reviewer account", "Create a dedicated account with only the permissions required for the review flow."],
  mfaOffForReviewerOnly: ["MFA off for the reviewer account only", "Provide a dedicated review login without an MFA challenge. Keep MFA enabled on other accounts. If your provider enforces MFA, document a supported reviewer sign-in path."],
  sampleDataLoaded: ["Fictional sample data loaded", "Seed fictional records and confirm that the dedicated account can see them after signing in."],
  separateLogin: ["Login separate from your own email", "Create a separate reviewer identity using a login you control for review and verify it in a fresh session."]
} satisfies Record<keyof z.infer<typeof reviewerAnswers>, [string, string]>

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

function result(structuredContent: Record<string, unknown>) {
  return {
    structuredContent,
    content: [{ type: "text" as const, text: JSON.stringify(structuredContent, null, 2) }]
  }
}

export function createServer() {
  const server = new McpServer({ name: "launchcheck", version: "1.0.0" })

  server.registerTool("check_tool_names", {
    title: "Check tool names",
    description: "Use to review proposed tool names and descriptions for vagueness, confusing similarity, format, and action mismatches.",
    annotations,
    inputSchema: z.object({
      tools: z.array(z.object({
        name: z.string().trim().min(1).max(256),
        description: z.string().trim().max(1500)
      })).min(1).max(50)
    }),
    outputSchema: z.object({
      checked: z.number().int(),
      flagged: z.number().int(),
      results: z.array(z.object({
        name: z.string(),
        status: z.enum(["clear", "flagged"]),
        issues: z.array(z.object({ code: z.string(), reason: z.string(), fix: z.string() }))
      }))
    })
  }, ({ tools }) => result(checkToolNames(tools)))

  server.registerTool("generate_test_plan", {
    title: "Generate a review test plan",
    description: "Use to draft five positive and three negative reviewer prompts per platform for ChatGPT on web and mobile.",
    annotations,
    inputSchema: z.object({
      description: descriptionSchema.describe("Short description of the app's purpose and supported workflows."),
      sampleRequest: z.string().trim().min(1).max(800).optional().describe("Optional prompt for a concrete happy-path scenario using fictional data.")
    }),
    outputSchema: testPlanSchema
  }, ({ description, sampleRequest }) => result(generateTestPlan(description, sampleRequest)))

  server.registerTool("draft_review_details", {
    title: "Draft review details",
    description: "Use to turn an app description and web/mobile test plan into submission text and a short note to the reviewer.",
    annotations,
    inputSchema: z.object({
      description: descriptionSchema,
      testPlan: testPlanSchema.describe("Test plan with eight cases per platform, such as the result from generate_test_plan.")
    }),
    outputSchema: z.object({
      reviewDetails: z.string(),
      reviewerNote: z.string(),
      replaceBeforeSubmitting: z.array(z.string())
    })
  }, ({ description, testPlan }) => result(draftReviewDetails(description, testPlan)))

  server.registerTool("check_reviewer_account", {
    title: "Check reviewer account readiness",
    description: "Use to turn four yes/no answers about a reviewer login into a readiness checklist with fixes. Supply answers as booleans.",
    annotations,
    inputSchema: reviewerAnswers,
    outputSchema: z.object({
      status: statusSchema,
      checks: z.array(z.object({
        id: z.string(),
        label: z.string(),
        status: statusSchema,
        fix: z.string().nullable()
      }))
    })
  }, answers => {
    const checks = Object.entries(reviewerChecks).map(([id, [label, fix]]) => {
      const passed = answers[id as keyof typeof answers]
      return { id, label, status: passed ? "pass" : "fail", fix: passed ? null : fix }
    })
    return result({ status: checks.every(check => check.status === "pass") ? "pass" : "fail", checks })
  })

  return server
}
