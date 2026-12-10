import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import type { RequestHandlerExtra } from "@modelcontextprotocol/sdk/shared/protocol.js"
import {
  CallToolRequestSchema,
  ElicitResultSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type ElicitRequestFormParams,
  type ServerNotification,
  type ServerRequest,
  type Tool
} from "@modelcontextprotocol/sdk/types.js"
import { z } from "zod"
import { answerKeys, answerLabel, checkReviewerAccount, normalizeAnswers, partialReviewerAnswers, reviewerAnswers } from "./account"
import { checkToolNames } from "./names"
import { descriptionSchema, draftReviewDetails, generateTestPlan, testPlanSchema } from "./review"

type CallContext = RequestHandlerExtra<ServerRequest, ServerNotification>
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const toolsSchema = z.array(z.object({
  name: z.string().trim().min(1).max(256),
  description: z.string().trim().min(1).max(1500)
})).min(1).max(50)
const issueSchema = z.object({ code: z.string(), reason: z.string(), fix: z.string() })
const nameResultsSchema = z.object({
  checked: z.number().int(),
  flagged: z.number().int(),
  results: z.array(z.object({
    name: z.string(),
    status: z.enum(["clear", "flagged"]),
    issues: z.array(issueSchema)
  }))
})
const draftSchema = z.object({
  reviewDetails: z.string(),
  reviewerNote: z.string(),
  replaceBeforeSubmitting: z.array(z.string())
})
const statusSchema = z.enum(["pass", "fail"])
const accountResultsSchema = z.object({
  status: statusSchema,
  checks: z.array(z.object({
    id: z.string(),
    label: z.string(),
    status: statusSchema,
    fix: z.string().nullable()
  }))
})
const sampleRequestSchema = z.string().trim().min(1).max(800).optional()
  .describe("Optional prompt for a concrete happy-path scenario using fictional data.")

const answerModeSchema = z.enum(["chat", "form"]).optional()
  .describe("Defaults to chat. Set to form only when the user explicitly asks for an MCP form.")
const formAnswerSchema = z.enum(["Yes", "No"])
const answerInstructions = "If answers are missing, ask the questions in plain chat and wait for the user's reply. Call this tool again with both the earlier answers and the new answers. Use true or false, or explicit yes/no text. Omit unknown answers. Use an MCP form only if the user asks for one."

function toolError(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] }
}

function describeIssues(issues: z.ZodError["issues"]) {
  return issues.slice(0, 4).map(issue => {
    const field = issue.path.reduce<string>((path, part) => typeof part === "number"
      ? `${path} item ${part + 1}`
      : [path, String(part)].filter(Boolean).join("."), "") || "Tool input"

    if (issue.code === "invalid_type") {
      const expected = { string: "text", boolean: "a yes/no answer (true or false)", array: "a list", object: "an object" }
      const label = expected[issue.expected as keyof typeof expected] ?? issue.expected
      return `${field} needs ${label}.`
    }
    if (issue.code === "invalid_union") return `${field} needs a yes/no answer (true or false).`
    if (issue.code === "too_small" || issue.code === "too_big") {
      const limit = issue.code === "too_small"
        ? `at least ${issue.minimum}`
        : `at most ${issue.maximum}`
      return `${field} needs ${limit} ${issue.origin === "string" ? "characters" : "items"}.`
    }
    return `${field} has an unsupported value.`
  }).join(" ")
}

function defineTool<Input extends z.ZodObject, Output extends z.ZodObject>(
  details: Pick<Tool, "name" | "title" | "description">,
  input: Input,
  output: Output,
  nextStep: string,
  run: (value: z.infer<Input>, context: CallContext) => Record<string, unknown> | Promise<Record<string, unknown>>
) {
  const definition: Tool = {
    ...details,
    annotations,
    inputSchema: z.toJSONSchema(input, { io: "input", target: "draft-07" }) as Tool["inputSchema"],
    outputSchema: z.toJSONSchema(output, { target: "draft-07" }) as Tool["outputSchema"]
  }

  return {
    definition,
    async call(raw: unknown, context: CallContext): Promise<CallToolResult> {
      try {
        const parsed = input.safeParse(raw ?? {})
        if (!parsed.success) return toolError(`${describeIssues(parsed.error.issues)} ${nextStep}`)
        const structuredContent = output.parse(await run(parsed.data, context))
        return { structuredContent, content: [{ type: "text", text: JSON.stringify(structuredContent, null, 2) }] }
      } catch (error) {
        if (error instanceof MissingAnswers) return toolError(error.message)
        return toolError(`LaunchCheck couldn't finish this check. Please try again. ${nextStep}`)
      }
    }
  }
}

class MissingAnswers extends Error {}

export function createServer() {
  const server = new Server({ name: "launchcheck", version: "1.0.0" }, { capabilities: { tools: {} } })

  async function completeAnswers(
    input: z.infer<typeof partialReviewerAnswers>,
    answerMode: z.infer<typeof answerModeSchema>,
    context: CallContext
  ) {
    const answers = normalizeAnswers(input)
    const missing = answerKeys.filter(key => answers[key] === undefined)
    if (missing.length === 0) return reviewerAnswers.parse(answers)

    const questions = missing.map((key, index) => `${index + 1}. ${reviewerAnswers.shape[key].description}`).join("\n")
    const nextStep = `Reply in this chat with Yes or No for each question below. Then LaunchCheck can retry using your earlier answers and your reply.\n${questions}`
    if (answerMode !== "form") throw new MissingAnswers(nextStep)
    if (!context.sessionId) {
      throw new MissingAnswers(`This connection can't display the reviewer-account form. ${nextStep}`)
    }

    const params: ElicitRequestFormParams = {
      mode: "form",
      message: `Select Yes or No for each question. If the form won't submit, reply in the chat with your answers.\n${questions}`,
      requestedSchema: {
        type: "object",
        properties: Object.fromEntries(missing.map(key => [key, {
          type: "string",
          enum: formAnswerSchema.options,
          title: answerLabel(key),
          description: reviewerAnswers.shape[key].description
        }])),
        required: missing
      }
    }

    try {
      const reply = await context.sendRequest({ method: "elicitation/create", params }, ElicitResultSchema, {
        timeout: 120_000,
        signal: context.signal
      })
      if (reply.action === "accept") {
        const supplied = reply.content ?? {}
        const pending = { ...answers }
        for (const key of missing) {
          const answer = formAnswerSchema.safeParse(supplied[key])
          if (!answer.success) throw new MissingAnswers(`The form response was incomplete or invalid. ${nextStep}`)
          pending[key] = answer.data === "Yes"
        }
        return reviewerAnswers.parse(pending)
      }
      const reason = reply.action === "decline" ? "The form was declined." : "The form was canceled."
      throw new MissingAnswers(`${reason} ${nextStep}`)
    } catch (error) {
      if (error instanceof MissingAnswers) throw error
      throw new MissingAnswers(`LaunchCheck couldn't collect the form answers. ${nextStep}`)
    }
  }

  const tools = [
    defineTool({
      name: "check_tool_names",
      title: "Check tool names",
      description: "Review proposed tool names and descriptions for vagueness, confusing similarity, format, and action mismatches."
    }, z.object({ tools: toolsSchema }), nameResultsSchema,
    "Send a list of 1 to 50 tools with a name and description for each.",
    ({ tools }) => checkToolNames(tools)),

    defineTool({
      name: "generate_test_plan",
      title: "Generate a review test plan",
      description: "Draft five positive and three negative reviewer prompts per platform for ChatGPT on web and mobile."
    }, z.object({ description: descriptionSchema, sampleRequest: sampleRequestSchema }), testPlanSchema,
    "Describe what the plugin does and optionally include a fictional example request.",
    ({ description, sampleRequest }) => generateTestPlan(description, sampleRequest)),

    defineTool({
      name: "draft_review_details",
      title: "Draft review details",
      description: "Turn a plugin description and web/mobile test plan into submission text and a short note to the reviewer."
    }, z.object({ description: descriptionSchema, testPlan: testPlanSchema }), draftSchema,
    "Provide the plugin description and the web and mobile test cases from generate_test_plan.",
    ({ description, testPlan }) => draftReviewDetails(description, testPlan)),

    defineTool({
      name: "check_reviewer_account",
      title: "Check reviewer account readiness",
      description: `Check four yes/no answers about a reviewer login. ${answerInstructions}`
    }, partialReviewerAnswers.extend({ answerMode: answerModeSchema }), accountResultsSchema,
    "Answer the reviewer-account questions as true for yes or false for no.",
    async ({ answerMode, ...answers }, context) => checkReviewerAccount(await completeAnswers(answers, answerMode, context))),

    defineTool({
      name: "build_review_packet",
      title: "Build a review packet",
      description: `Check whether a plugin is ready for OpenAI review and prepare a test plan, Review details, and a reviewer note in one call. ${answerInstructions}`
    }, z.object({
      description: descriptionSchema,
      tools: toolsSchema,
      reviewerAccount: partialReviewerAnswers.optional(),
      answerMode: answerModeSchema,
      sampleRequest: sampleRequestSchema
    }), draftSchema.extend({
      readiness: z.enum(["Ready", "Not ready"]),
      issues: z.array(issueSchema.extend({
        source: z.enum(["tool_name", "reviewer_account"]),
        subject: z.string()
      })),
      toolNames: nameResultsSchema,
      reviewerAccount: accountResultsSchema,
      testPlan: testPlanSchema
    }),
    "Provide the plugin description, tool names and descriptions, and any reviewer-account answers you know.",
    async ({ description, tools, reviewerAccount, sampleRequest, answerMode }, context) => {
      const answers = await completeAnswers(reviewerAccount ?? {}, answerMode, context)
      const account = checkReviewerAccount(answers)
      const toolNames = checkToolNames(tools)
      const testPlan = generateTestPlan(description, sampleRequest)
      const issues = [
        ...toolNames.results.flatMap(({ name, issues }) => issues.map(issue => ({
          ...issue, source: "tool_name", subject: name
        }))),
        ...account.checks.flatMap(({ id, label, fix }) => fix === null ? [] : [{
          code: id, subject: label, source: "reviewer_account", reason: `${label} needs attention.`, fix
        }])
      ]
      return {
        readiness: issues.length === 0 ? "Ready" : "Not ready",
        issues,
        toolNames,
        reviewerAccount: account,
        testPlan,
        ...draftReviewDetails(description, testPlan)
      }
    })
  ]

  const byName = new Map(tools.map(tool => [tool.definition.name, tool]))
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: tools.map(tool => tool.definition) }))
  server.setRequestHandler(CallToolRequestSchema, (request, context) => {
    const tool = byName.get(request.params.name)
    return tool?.call(request.params.arguments, context)
      ?? toolError("LaunchCheck doesn't recognize that tool. List the available tools and try again.")
  })
  return server
}
