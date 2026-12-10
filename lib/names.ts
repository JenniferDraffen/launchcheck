const genericNames = /^(run|execute|process|handle|manage|helper|tool|action|do|perform|call|fetch|get|update|create|test)( (it|thing|stuff|data|task|request|operation|action|tool|item|info|result|something))?$/i
const readVerbs = /^(get|list|find|search|read|view|show|lookup|preview|fetch|check)$/
const writeVerbs = /^(create|add|save|delete|remove|update|edit|send|publish|modify|cancel)$/
const writeDescription = /^(creates?|adds?|saves?|deletes?|removes?|updates?|edits?|sends?|publishes?|modif(y|ies)|cancels?)\b/i
const readDescription = /^(only\s+)?(lists?|search(es)?|returns?|retrieves?|reads?|shows?|finds?|fetch(es)?)\b/i
const readOnlyDescription = /\b(read[- ]only|without (making )?changes|no changes)\b/i

function words(name: string) {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_\-.]+/g, " ").trim().toLowerCase()
}

export function checkToolNames(tools: { name: string; description: string }[]) {
  const normalized = tools.map(({ name }) => words(name))
  const counts = new Map<string, number>()
  for (const name of normalized) counts.set(name, (counts.get(name) ?? 0) + 1)

  const results = tools.map(({ name, description }, index) => {
    const label = normalized[index]
    const verb = label.split(/\s+/)[0]
    const issues: { code: string; reason: string; fix: string }[] = []

    if (!/^[A-Za-z0-9_.-]{1,128}$/.test(name)) {
      issues.push({
        code: "name_format",
        reason: "The name contains unsupported characters or exceeds 128 characters.",
        fix: "Use 1 to 128 ASCII letters, digits, underscores, hyphens, or dots."
      })
    }
    if (genericNames.test(label) || !label) {
      issues.push({
        code: "vague_name",
        reason: "The name leaves the action or target unclear.",
        fix: "Name the specific action and object, such as list_sample_recipes."
      })
    }
    if (description.replace(/[.!?]+$/, "").split(/\s+/).length < 4 || words(description.replace(/[.!?]+$/, "")) === label) {
      issues.push({
        code: "unclear_description",
        reason: "The description gives too little context to choose the tool reliably.",
        fix: "Say when to use the tool, which object it acts on, and what it returns or changes."
      })
    }
    if (counts.get(label)! > 1) {
      issues.push({
        code: "similar_name",
        reason: "Another supplied tool has the same name after normalizing case and separators.",
        fix: "Give each tool a distinct name that highlights its purpose."
      })
    }
    const action = description.replace(/^use (this tool )?to\s+/i, "")
    if ((readVerbs.test(verb) && writeDescription.test(action)) ||
        (writeVerbs.test(verb) && readDescription.test(action) && readOnlyDescription.test(description))) {
      issues.push({
        code: "action_mismatch",
        reason: "The name and description imply different side effects.",
        fix: "Match the name to what the tool actually does and state any changes in its description."
      })
    }

    return { name, status: issues.length ? "flagged" : "clear", issues }
  })

  return {
    checked: results.length,
    flagged: results.filter(({ issues }) => issues.length > 0).length,
    results
  }
}
