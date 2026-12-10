import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { InitializeRequestSchema } from "@modelcontextprotocol/sdk/types.js"
import { createServer } from "../../lib/server"

export const runtime = "nodejs"
export const maxDuration = 150

const sessions = new Map<string, { transport: WebStandardStreamableHTTPServerTransport; expiresAt: number }>()
const sessionLifetime = 15 * 60_000
const sessionLimit = 128

function protocolError(status: number, code: number, message: string, headers?: HeadersInit) {
  return Response.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status, headers })
}

function checkOrigin(request: Request) {
  const origin = request.headers.get("origin")
  if (origin && origin !== new URL(request.url).origin) {
    return protocolError(403, -32000, "Invalid Origin")
  }
}

async function pruneSessions() {
  const now = Date.now()
  for (const session of sessions.values()) {
    if (session.expiresAt <= now) await session.transport.close()
  }
}

function sessionNotFound() {
  return protocolError(404, -32001, "MCP session expired or unavailable. Reconnect, or use a connection without forms and supply all reviewer-account answers.")
}

export async function POST(request: Request) {
  const originError = checkOrigin(request)
  if (originError) return originError

  await pruneSessions()
  const sessionId = request.headers.get("mcp-session-id")
  if (sessionId !== null) {
    const session = sessions.get(sessionId)
    if (!session) return sessionNotFound()
    session.expiresAt = Date.now() + sessionLifetime
    return session.transport.handleRequest(request)
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return protocolError(400, -32700, "Send a valid JSON-RPC request body.")
  }

  const initialize = InitializeRequestSchema.safeParse(body)
  const elicitation = initialize.success ? initialize.data.params.capabilities.elicitation : undefined
  const supportsForm = elicitation !== undefined && (elicitation.form !== undefined || elicitation.url === undefined)
  const server = createServer()

  if (supportsForm && sessions.size < sessionLimit) {
    const id = crypto.randomUUID()
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => id,
      onsessioninitialized: () => {
        sessions.set(id, { transport, expiresAt: Date.now() + sessionLifetime })
      }
    })
    server.onclose = () => { sessions.delete(id) }
    await server.connect(transport)
    const response = await transport.handleRequest(request, { parsedBody: body })
    if (!sessions.has(id)) await server.close()
    return response
  }

  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
  try {
    await server.connect(transport)
    return await transport.handleRequest(request, { parsedBody: body })
  } finally {
    await server.close()
  }
}

export function GET(request: Request) {
  return checkOrigin(request) ?? protocolError(405, -32000, "Use POST to call LaunchCheck.", { Allow: "POST, DELETE" })
}

export async function DELETE(request: Request) {
  const originError = checkOrigin(request)
  if (originError) return originError

  await pruneSessions()
  const sessionId = request.headers.get("mcp-session-id")
  if (sessionId === null) return protocolError(405, -32000, "Use POST to call LaunchCheck.", { Allow: "POST, DELETE" })
  const session = sessions.get(sessionId)
  if (!session) return sessionNotFound()
  return session.transport.handleRequest(request)
}
