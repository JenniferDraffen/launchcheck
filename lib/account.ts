import { z } from "zod"

export const reviewerAnswers = z.object({
  dedicatedAccount: z.boolean().describe("Is the account dedicated to review?"),
  mfaOffForReviewerOnly: z.boolean().describe("Is MFA off for the reviewer account only?"),
  sampleDataLoaded: z.boolean().describe("Is fictional sample data loaded and visible to the reviewer?"),
  separateLogin: z.boolean().describe("Is the reviewer login separate from your own email?")
})

const answerInput = z.union([z.boolean(), z.enum(["yes", "no", "unsure", "Yes", "No", "Unsure"])])

export const partialReviewerAnswers = z.object({
  dedicatedAccount: answerInput.optional().describe(reviewerAnswers.shape.dedicatedAccount.description!),
  mfaOffForReviewerOnly: answerInput.optional().describe(reviewerAnswers.shape.mfaOffForReviewerOnly.description!),
  sampleDataLoaded: answerInput.optional().describe(reviewerAnswers.shape.sampleDataLoaded.description!),
  separateLogin: answerInput.optional().describe(reviewerAnswers.shape.separateLogin.description!)
})

export function normalizeAnswers(answers: z.infer<typeof partialReviewerAnswers>): Partial<ReviewerAnswers> {
  const normalized: Partial<ReviewerAnswers> = {}
  for (const key of answerKeys) {
    const value = answers[key]
    if (typeof value === "boolean") normalized[key] = value
    if (value === "yes" || value === "Yes") normalized[key] = true
    if (value === "no" || value === "No") normalized[key] = false
  }
  return normalized
}
export type ReviewerAnswers = z.infer<typeof reviewerAnswers>
type AnswerKey = keyof ReviewerAnswers

const checks = {
  dedicatedAccount: ["Dedicated reviewer account", "Create a dedicated account with only the permissions required for the review flow."],
  mfaOffForReviewerOnly: ["MFA off for the reviewer account only", "Provide a dedicated review login without an MFA challenge. Keep MFA enabled on other accounts. If your provider enforces MFA, document a supported reviewer sign-in path."],
  sampleDataLoaded: ["Fictional sample data loaded", "Seed fictional records and confirm that the dedicated account can see them after signing in."],
  separateLogin: ["Login separate from your own email", "Create a separate reviewer identity using a login you control for review and verify it in a fresh session."]
} satisfies Record<AnswerKey, [string, string]>

export const answerKeys = reviewerAnswers.keyof().options

export function answerLabel(key: AnswerKey) {
  return checks[key][0]
}

export function checkReviewerAccount(answers: ReviewerAnswers) {
  const results = answerKeys.map(id => {
    const [label, fix] = checks[id]
    const passed = answers[id]
    return { id, label, status: passed ? "pass" : "fail", fix: passed ? null : fix }
  })
  return { status: results.every(check => check.status === "pass") ? "pass" : "fail", checks: results }
}
