---
name: review-readiness
description: Use when a developer wants to check a ChatGPT plugin for OpenAI review or draft review details with LaunchCheck.
---

# Prepare a plugin for review

1. Ask for the plugin's purpose and its tool names and descriptions. Use fictional examples.
2. If the plugin uses a reviewer login, collect the four reviewer-account answers in chat. Ask only for missing answers. Keep real passwords, tokens, and other credentials out of the conversation. If the plugin is public and requires no login, explain that the reviewer-account checklist is inapplicable and use the standalone tools.
3. When reviewer login answers are available, call `build_review_packet` with the description, tool list, and answers. If it reports missing answers, ask those questions in chat, then include the earlier and new answers in the next call.
4. Summarize the readiness result and actionable fixes. Share the generated prompts, expected outcomes, and draft review text. Ask the developer to run the tests and replace any setup placeholders before submission.
