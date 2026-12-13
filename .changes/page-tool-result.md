---
type: added
---
**Report a page tool's status on resume.** Pass `resumeToolResult({ status, content })` to `agent.resume` after `pauseHere`. A declared failure or refusal now reaches saved history and supported providers just as it does for a direct tool return. Ordinary strings and JSON still pass through as answers.
