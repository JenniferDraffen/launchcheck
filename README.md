# LaunchCheck

LaunchCheck helps developers prepare a ChatGPT app for OpenAI review. It is a TypeScript Next.js app with a Streamable HTTP endpoint at `/mcp`, powered by the official Model Context Protocol SDK. It uses local rules and templates. No model API key, database, or environment variables are required.

## Run locally

Use Node.js 24 and npm. From this directory, run:

```sh
npm ci
npm run dev
```

Connect an MCP client to `http://localhost:3000/mcp` using **Streamable HTTP**. To try the five tools in MCP Inspector, run:

```sh
npx @modelcontextprotocol/inspector
```

Choose **Streamable HTTP**, enter the endpoint, connect, then use **Tools → List Tools**. For a production build locally, use `npm run build` followed by `npm start`.

## Deploy on Vercel Hobby

1. Push this directory to a Git repository you control and import it as a new project in your personal Vercel Hobby workspace.
2. Set the root directory to the folder containing `package.json`, select the **Next.js** preset, and use Node.js **24.x**. Keep the default build settings.
3. Deploy and copy the production HTTPS URL. Append `/mcp` to it. Confirm that the production endpoint is reachable without Vercel Deployment Protection.
4. Verify the production URL using MCP Inspector. In ChatGPT, enable developer mode if available in your workspace, then create a custom app with the HTTPS MCP URL and **No authentication**. Connect the app and try a request such as “Use LaunchCheck to check the tool name `process_data` with the description ‘Handles data.’”

The app fits the Hobby plan for eligible personal, non-commercial use subject to Vercel’s usage limits. The endpoint uses POST for MCP tool calls. GET returns HTTP 405, and DELETE closes an active form session. LaunchCheck returns the same JSON data in MCP `structuredContent` and in a text fallback for clients.

If reviewer-account answers are missing, LaunchCheck asks only those questions in plain chat. Answer Yes or No in your next message. The client should call the same tool again with the new answers and the answers already supplied. The tools accept booleans or yes/no text. Omitted answers and “Unsure” remain unanswered.

Clients that advertise form elicitation can explicitly set `answerMode: "form"` on either reviewer-account tool. The MCP form has a required Yes/No choice for each missing answer, with no preselected answers. If the form stalls, reply in chat. Form sessions live in the server process, so a Vercel cold start or instance change can interrupt them. The default chat flow works without a form session.

The root `plugin.json` sets the packaged plugin's default prompt under `extensions.com.openai.interface`.

## Tools and fictional examples

| Tool | Input | Structured result |
| --- | --- | --- |
| `check_tool_names` | `tools`, a list of `{name, description}` objects | Counts and per-tool findings with reasons and fixes |
| `generate_test_plan` | `description`, with an optional fictional `sampleRequest` | Five positive and three negative prompts each for web and mobile, with expected results |
| `draft_review_details` | `description` and `testPlan`, the structured result from the previous tool | Review details, a short reviewer note, and a reminder to fill in reviewer setup |
| `check_reviewer_account` | Four yes/no answers. Omit unknown answers to get a follow-up in chat. | Overall pass/fail, plus each check and a fix for any failed item |
| `build_review_packet` | `description`, `tools`, optional `sampleRequest`, and known answers inside `reviewerAccount` | Readiness, issues and fixes, the web/mobile test plan, draft Review details, and reviewer note |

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

The example fails the sample data check. To build a packet in one call, combine the description and tool list above and put the four answers inside `reviewerAccount`. A packet is marked Ready when the tool-name and reviewer-account checks have no findings. Run the test plan and complete the reviewer setup in the draft before submitting. The checklist uses self-reported answers and does not attempt a login. Use fictional examples and keep credentials out of LaunchCheck tool inputs. The name checks are heuristic and the review text is a draft.

## Draft upload

Download `dist/launchcheck-plugin.zip` from GitHub or rebuild it with `python3 scripts/package-plugin.py`. The archive contains the portal manifests, listing icon, and review-readiness skill. It points to the public Vercel MCP endpoint with no authentication.

Upload the ZIP in the [OpenAI plugin portal](https://platform.openai.com/plugins) to create a draft. The manifest includes five positive and three negative review cases. The portal handles domain verification and its own checks after upload. Add a reviewer-accessible video walkthrough before submitting for review.

## Test

Run `npm test` to build the production server and exercise it over Streamable HTTP with the official MCP client. Run `npm run typecheck` to check TypeScript separately.

## References

- [OpenAI Plugins developer documentation](https://developers.openai.com/plugins/)
- [Model Context Protocol TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)
- [Vercel Hobby plan](https://vercel.com/docs/plans/hobby)
