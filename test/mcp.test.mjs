import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { createServer } from "node:net"
import { once } from "node:events"
import { before, after, test } from "node:test"
import { setTimeout as delay } from "node:timers/promises"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv"
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js"

const description = "Clover Pantry lists fictional recipes for a sample pantry."
const tools = [{ name: "list_pantry_recipes", description: "Lists fictional recipes matching the sample pantry." }]
const answers = { dedicatedAccount: true, mfaOffForReviewerOnly: true, sampleDataLoaded: true, separateLogin: true }
let processHandle
let endpoint
let client

before(async () => {
  const listener = createServer()
  listener.listen(0, "127.0.0.1")
  await once(listener, "listening")
  const { port } = listener.address()
  await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()))
  endpoint = new URL(`http://127.0.0.1:${port}/mcp`)
  processHandle = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", endpoint.hostname, "--port", String(port)], { stdio: "inherit" })
  for (let attempt = 0; attempt < 50; attempt++) {
    if (processHandle.exitCode !== null) break
    const response = await fetch(endpoint).catch(() => undefined)
    if (response?.status === 405) {
      client = (await connect()).client
      return
    }
    await delay(100)
  }
  assert.fail("The production MCP endpoint did not start.")
})

after(async () => {
  await client?.close()
  if (processHandle?.exitCode === null) {
    const exited = once(processHandle, "exit")
    processHandle.kill()
    await exited
  }
})

async function connect(onForm, capabilities = onForm ? { elicitation: { form: {} } } : {}) {
  const client = new Client({ name: "launchcheck-tests", version: "1.0.0" }, { capabilities })
  const transport = new StreamableHTTPClientTransport(endpoint)
  if (onForm) client.setRequestHandler(ElicitRequestSchema, onForm)
  await client.connect(transport)
  return { client, transport }
}

async function call(name, args, caller = client) {
  return caller.callTool({ name, arguments: args }, undefined, { timeout: 5_000 })
}

function data(result) {
  assert.equal(result.isError, undefined, JSON.stringify(result))
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  return result.structuredContent
}

function errorText(result, expected) {
  assert.equal(result.isError, true)
  assert.match(result.content[0].text, expected)
}

test("lists five tools, each with input and output schemas", async () => {
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(tool => tool.name), [
    "check_tool_names", "generate_test_plan", "draft_review_details", "check_reviewer_account", "build_review_packet"
  ])
  assert.equal(client.getServerCapabilities().resources, undefined)
  for (const tool of tools) {
    assert.equal(tool.inputSchema.type, "object")
    assert.equal(tool.outputSchema.type, "object")
    assert.equal(tool._meta?.ui?.resourceUri, undefined)
    assert.equal(tool._meta?.["openai/outputTemplate"], undefined)
  }
})

test("builds one packet from the same results as the four standalone tools", async () => {
  const toolNames = data(await call("check_tool_names", { tools }))
  const testPlan = data(await call("generate_test_plan", { description }))
  const draft = data(await call("draft_review_details", { description, testPlan }))
  const reviewerAccount = data(await call("check_reviewer_account", answers))
  for (const cases of Object.values(testPlan)) {
    assert.equal(cases.filter(test => test.polarity === "positive").length, 5)
    assert.equal(cases.filter(test => test.polarity === "negative").length, 3)
  }
  const packet = data(await call("build_review_packet", { description, tools, reviewerAccount: answers }))
  assert.equal(packet.readiness, "Ready")
  assert.deepEqual(packet.issues, [])
  assert.deepEqual(packet.toolNames, toolNames)
  assert.deepEqual(packet.testPlan, testPlan)
  assert.deepEqual(packet.reviewerAccount, reviewerAccount)
  for (const [key, value] of Object.entries(draft)) assert.deepEqual(packet[key], value)
})

test("reports each tool and reviewer-account issue with a fix", async () => {
  const packet = data(await call("build_review_packet", {
    description,
    tools: [{ name: "process_data", description: "Handles data." }],
    reviewerAccount: { ...answers, sampleDataLoaded: false }
  }))
  assert.equal(packet.readiness, "Not ready")
  assert.deepEqual(packet.issues.map(issue => issue.code), ["vague_name", "unclear_description", "sampleDataLoaded"])
  assert.ok(packet.issues.every(issue => issue.fix.length > 0))
  assert.ok(packet.reviewDetails.includes(description))
  assert.ok(packet.reviewerNote.length > 0)
  for (const id of Object.keys(answers)) {
    const account = data(await call("check_reviewer_account", { ...answers, [id]: false }))
    assert.equal(account.status, "fail")
    assert.deepEqual(account.checks.filter(check => check.fix).map(check => check.id), [id])
  }
})

test("each tool gives friendly errors and next steps for empty and invalid arguments", async () => {
  const invalid = [
    ["check_tool_names", { tools: [] }, /list of 1 to 50/],
    ["generate_test_plan", { description: "  " }, /Describe what the plugin does/],
    ["draft_review_details", { description, testPlan: { web: [], mobile: [] } }, /web and mobile test cases/],
    ["check_reviewer_account", { dedicatedAccount: "maybe" }, /yes\/no answer/],
    ["build_review_packet", { description, tools, reviewerAccount: { sampleDataLoaded: 1 } }, /yes\/no answer/]
  ]
  for (const [name, args, expected] of invalid) {
    errorText(await call(name, {}), /Send|Describe|Provide|Reply/)
    errorText(await call(name, args), expected)
  }
  errorText(await call("unknown_tool", {}), /List the available tools/)
})

test("clients without form support get a missing-answer error from both tools", async () => {
  const { sampleDataLoaded, ...partial } = answers
  for (const [name, args] of [
    ["check_reviewer_account", { ...partial, answerMode: "form" }],
    ["build_review_packet", { description, tools, reviewerAccount: partial, answerMode: "form" }]
  ]) {
    const result = await call(name, args)
    errorText(result, /Reply in this chat[\s\S]*Is fictional sample data loaded/)
    assert.doesNotMatch(result.content[0].text, /Is the account dedicated to review/)
  }
  const urlOnly = await connect(undefined, { elicitation: { url: {} } })
  try {
    assert.equal(urlOnly.transport.sessionId, undefined)
    errorText(await call("check_reviewer_account", partial, urlOnly.client), /Is fictional sample data loaded/)
  } finally {
    await urlOnly.client.close()
  }
})

test("chat is the default even for form clients and the next call accepts the user's replies", async () => {
  const session = await connect(() => {
    assert.fail("The default path must not send an elicitation request.")
  })
  try {
    const partial = { dedicatedAccount: true, mfaOffForReviewerOnly: false, sampleDataLoaded: "Unsure" }
    for (const [name, args] of [
      ["check_reviewer_account", partial],
      ["build_review_packet", { description, tools, reviewerAccount: partial }]
    ]) {
      const result = await call(name, args, session.client)
      errorText(result, /Reply in this chat[\s\S]*sample data loaded[\s\S]*reviewer login separate/)
      assert.doesNotMatch(result.content[0].text, /account dedicated|MFA/)
    }
    const replied = { ...partial, sampleDataLoaded: "Yes", separateLogin: "no" }
    const packet = data(await call("build_review_packet", { description, tools, reviewerAccount: replied }, session.client))
    assert.deepEqual(packet.issues.map(issue => issue.code), ["mfaOffForReviewerOnly", "separateLogin"])
    const account = data(await call("check_reviewer_account", replied, session.client))
    assert.deepEqual(account, packet.reviewerAccount)
  } finally {
    await session.transport.terminateSession()
    await session.client.close()
  }
})

test("opt-in forms validate only the two missing answers and never preselect an answer", async () => {
  const forms = []
  const session = await connect(({ params }) => {
    forms.push(params)
    return { action: "accept", content: { sampleDataLoaded: "Yes", separateLogin: "Yes", dedicatedAccount: "No" } }
  })
  try {
    assert.ok(session.transport.sessionId)
    const partial = { dedicatedAccount: true, mfaOffForReviewerOnly: true }
    const account = data(await call("check_reviewer_account", { ...partial, answerMode: "form" }, session.client))
    const packet = data(await call("build_review_packet", { description, tools, reviewerAccount: partial, answerMode: "form" }, session.client))
    for (const form of forms) {
      assert.equal(form.mode, "form")
      assert.match(form.message, /reply in the chat/)
      assert.deepEqual(form.requestedSchema.required, ["sampleDataLoaded", "separateLogin"])
      assert.deepEqual(Object.keys(form.requestedSchema.properties), ["sampleDataLoaded", "separateLogin"])
      for (const field of Object.values(form.requestedSchema.properties)) {
        assert.equal(field.type, "string")
        assert.deepEqual(field.enum, ["Yes", "No"])
        assert.equal("default" in field, false)
      }
      const validate = new AjvJsonSchemaValidator().getValidator(form.requestedSchema)
      assert.equal(validate({}).valid, false)
      assert.equal(validate({ sampleDataLoaded: "Yes" }).valid, false)
      assert.equal(validate({ sampleDataLoaded: "Yes", separateLogin: "Unsure" }).valid, false)
      assert.equal(validate({ sampleDataLoaded: "Yes", separateLogin: "Yes" }).valid, true)
      assert.equal(validate({ sampleDataLoaded: "No", separateLogin: "Yes" }).valid, true)
    }
    assert.equal(forms.length, 2)
    assert.equal(account.status, "pass")
    assert.equal(packet.readiness, "Ready")
    await session.transport.terminateSession()
  } finally {
    await session.client.close()
  }
})

test("handles declined, canceled, and incomplete forms without crashing", async () => {
  const replies = [
    [{ action: "decline" }, /form was declined/],
    [{ action: "cancel" }, /form was canceled/],
    [{ action: "accept", content: {} }, /form response was incomplete/]
  ]
  for (const [reply, expected] of replies) {
    const session = await connect(() => reply)
    try {
      errorText(await call("check_reviewer_account", { answerMode: "form" }, session.client), expected)
    } finally {
      await session.transport.terminateSession()
      await session.client.close()
    }
  }
})

test("supports legacy form capability and asks all four when answers are omitted", async () => {
  let asked
  const session = await connect(({ params }) => {
    asked = params.requestedSchema.required
    return { action: "accept", content: Object.fromEntries(Object.keys(answers).map(key => [key, "Yes"])) }
  }, { elicitation: {} })
  try {
    const packet = data(await call("build_review_packet", { description, tools, answerMode: "form" }, session.client))
    assert.equal(packet.readiness, "Ready")
    assert.deepEqual(asked, Object.keys(answers))
  } finally {
    await session.transport.terminateSession()
    await session.client.close()
  }
})

test("preserves HTTP protocol errors and sets the plugin prompt", async () => {
  const malformed = await fetch(endpoint, { method: "POST", body: "{" })
  assert.equal(malformed.status, 400)
  assert.equal((await malformed.json()).error.code, -32700)
  assert.equal((await fetch(endpoint, { method: "POST", headers: { origin: "https://fictional.example" } })).status, 403)
  assert.equal((await fetch(endpoint, { method: "DELETE", headers: { "mcp-session-id": "missing" } })).status, 404)
  const manifest = JSON.parse(readFileSync(new URL("../plugin.json", import.meta.url), "utf8"))
  assert.deepEqual(manifest.extensions["com.openai"].interface.defaultPrompt, ["Check if my plugin is ready for OpenAI review."])
  assert.equal(existsSync(new URL("../LaunchCheck.html", import.meta.url)), false)
})
