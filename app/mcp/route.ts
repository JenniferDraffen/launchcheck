import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { createServer } from "../../lib/server"

export const runtime = "nodejs"

export async function POST(request: Request) {
  const origin = request.headers.get("origin")
  if (origin && origin !== new URL(request.url).origin) {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Invalid Origin" } }, { status: 403 })
  }

  const server = createServer()
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
  try {
    await server.connect(transport)
    return await transport.handleRequest(request)
  } finally {
    await server.close()
  }
}

function methodNotAllowed() {
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Use POST for this stateless MCP endpoint." } },
    { status: 405, headers: { Allow: "POST" } }
  )
}

export { methodNotAllowed as GET, methodNotAllowed as DELETE }
