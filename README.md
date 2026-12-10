# LaunchCheck

LaunchCheck helps developers prepare a ChatGPT app for OpenAI review. It is a TypeScript Next.js app with a stateless Streamable HTTP endpoint at `/mcp`, powered by the official Model Context Protocol SDK. It uses local rules and templates. No model API key, database, or environment variables are required.

## Run locally

Use Node.js 24 and npm. From this directory, run:

```sh
npm ci
npm run dev
```

Connect an MCP client to `http://localhost:3000/mcp` using **Streamable HTTP**. To try the four tools in MCP Inspector, run:

```sh
npx @modelcontextprotocol/inspector
```

Choose **Streamable HTTP**, enter the endpoint, connect, then use **Tools → List Tools**. For a production build locally, use `npm run build` followed by `npm start`.

## Deploy on Vercel Hobby

1. Push this directory to a Git repository you control and import it as a new project in your personal Vercel Hobby workspace.
2. Set the root directory to the folder containing `package.json`, select the **Next.js** preset, and use Node.js **24.x**. Keep the default build settings.
3. Deploy and copy the production HTTPS URL. Append `/mcp` to it. Confirm that the production endpoint is reachable without Vercel Deployment Protection.
4. Verify the production URL using MCP Inspector. In ChatGPT, enable developer mode if available in your workspace, then create a custom app with the HTTPS MCP URL and **No authentication**. Connect the app and try a request such as “Use LaunchCheck to check the tool name `process_data` with the description ‘Handles data.’”

The app fits the Hobby plan for eligible personal, non-commercial use subject to Vercel’s usage limits. The endpoint is stateless, uses POST, and returns HTTP 405 for GET and DELETE. A browser GET is therefore not a connection test. LaunchCheck uses the same JSON data in MCP `structuredContent` and in a text fallback for clients.

## Tools and fictional examples

| Tool | Input | Structured result |
| --- | --- | --- |
| `check_tool_names` | `tools`, a list of `{name, description}` objects | Counts and per-tool findings with reasons and fixes |
| `generate_test_plan` | `description`, with an optional fictional `sampleRequest` | Five positive and three negative prompts each for web and mobile, with expected results |
| `draft_review_details` | `description` and `testPlan`, the structured result from the previous tool | Review details, a short reviewer note, and a reminder to fill in reviewer setup |
| `check_reviewer_account` | Four yes/no answers as booleans | Overall pass/fail, plus each check and a fix for any failed item |

Example inputs for the fictional **Clover Pantry** app:

```json
{
  "tools": [
    {"name": "process_data", "description": "Handles data."},
    {"name": "list_pantry_recipes", "description": "Lists fictional recipes that match the ingredients in a sample pantry."}
  ]
}
```

```json
{
  "description": "Clover Pantry lists fictional recipes that match ingredients in a sample pantry.",
  "sampleRequest": "Find a fictional recipe using moon pears and blue oats."
}
```

Copy the resulting web and mobile arrays into `testPlan` and pass it with the same description to `draft_review_details`. Replace the setup placeholder before submitting. Run the cases on both platforms and adjust the expected results to match the app's actual behavior.

```json
{
  "dedicatedAccount": true,
  "mfaOffForReviewerOnly": true,
  "sampleDataLoaded": false,
  "separateLogin": true
}
```

The example fails the sample data check. The checklist uses self-reported answers and does not attempt a login. Use fictional examples and keep credentials out of LaunchCheck tool inputs. The name checks are heuristic and the review text is a draft.

## References

- [OpenAI Apps SDK developer documentation](https://developers.openai.com/apps-sdk/)
- [Model Context Protocol TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)
- [Vercel Hobby plan](https://vercel.com/docs/plans/hobby)
