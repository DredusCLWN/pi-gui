/** Known send failures map to "what happened → what to do" (design.md #5). */
export function describeComposerError(lastError: string): { title: string; advice: string } | null {
  if (/not loaded|load.*model|model.*not.*available/i.test(lastError))
    return {
      title: "The selected model is not loaded.",
      advice: "Load the model on your local server, then send again.",
    };
  if (
    /\b(?:ECONNREFUSED|ENOTFOUND|EHOSTUNREACH)\b|fetch failed|network (?:error|request failed|is unreachable)|socket (?:error|hang up)|\btimed out\b|(?:^|\bHTTP\s+|\bstatus(?: code)?\s*[:=]?\s*)409\b|\bservice unavailable\b/i.test(
      lastError,
    )
  )
    return {
      title: "The provider server is unreachable.",
      advice: "Check the provider connection and configured address, then try again.",
    };
  if (/declined|approval/i.test(lastError))
    return {
      title: "The action was declined.",
      advice: "Approve the action or rephrase the task so it does not need it.",
    };
  if (/sandbox/i.test(lastError))
    return {
      title: "The sandbox refused the operation.",
      advice: "Retry with host_access:true or approve running outside the sandbox.",
    };
  // Unknown errors keep their verbatim text without an invented title.
  return null;
}
