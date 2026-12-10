# LaunchCheck privacy

LaunchCheck receives the plugin descriptions, tool definitions, test cases, and reviewer-account answers sent with its MCP tool calls. It uses those inputs to generate the requested report or draft. The reviewer-account checklist takes yes/no answers and never attempts to sign in to an account.

The LaunchCheck server does not write tool inputs or results to a database or send them to a model provider. Opt-in MCP form sessions keep temporary state in server memory. ChatGPT and Vercel handle requests on their respective platforms under their own privacy policies.

Use fictional samples. Keep real reviewer credentials, tokens, and personal data out of tool calls.

Questions can be raised through the [project issue tracker](https://github.com/JenniferDraffen/launchcheck/issues). Avoid posting personal data in public issues.
